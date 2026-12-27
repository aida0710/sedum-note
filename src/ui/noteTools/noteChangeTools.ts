// メモを作る・結合する・ゴミ箱に入れるツールと、本文のほかの項目を変えるツール。
// 今ある本文を直すツールは noteBodyTools.ts など、ノートブックのツールは notebookTools.ts。

import type { VersionChangedBy } from "../../core/local/localStore";
import type { LiveNote } from "../../core/notes/noteRecords";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { currentTemplateTimeValues } from "../editor/templateTimeValues";
import { translate } from "../i18n/translate";
import { bodyRevisionOf } from "./bodyRevision";
import { writeBodyDocument } from "./bodyWriter";
import { UNDO_HINT } from "./bulkUndoTools";
import { markdownWarnings } from "./markdownWarnings";
import { bodyDocumentOf, readMarkdown } from "./noteBodyChange";
import { applyNoteFieldEdit, NOTE_FIELD_PROPERTIES, noteFieldEditOf } from "./noteFieldArguments";
import { MAX_LISTED_NOTES, NOTE_IDS_SCHEMA, noteListPreview, notesWithIds } from "./noteLists";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, type PreparedNoteToolCall, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { ID_SCHEMA, NOTE_ID_PROPERTY, NULLABLE_ID_SCHEMA, objectSchema, optionalString } from "./toolArguments";

export function noteChangeTools(context: NoteToolContext, changedBy: VersionChangedBy): NoteTool[] {
  const { repository, noteOf, notebookIdArgument, notebookName, describeNote, describeNoteAfterChange, trashWarnings, importContext } = context;

  const copyOf = (source: LiveNote, { title, notebookId }: { title?: string; notebookId?: string | null }): Promise<LiveNote> => (source.content.isTemplate
    ? repository.createNoteFromTemplate({ templateId: source.id, timeValues: currentTemplateTimeValues(), changes: { ...(title === undefined ? {} : { title }), notebookId: notebookId ?? null } })
    : repository.duplicateNote(source.id, title ?? translate("editor.duplicateTitle", { title: source.content.title || translate("sidebar.untitled") })));

  const prepareCopy = (source: LiveNote, toolArguments: ToolArguments): PreparedNoteToolCall => {
    if (toolArguments.markdown !== undefined) {
      throw new NoteToolError("pass either markdown or copyFromNoteId");
    }
    const title = optionalString(toolArguments, "title");
    const notebookId = notebookIdArgument(toolArguments);
    return {
      preview: { kind: source.content.isTemplate ? "createNoteFromTemplate" : "duplicateNote", noteId: source.id, title: titleOrFirstLine(source) },
      isCurrent: ALWAYS_CURRENT,
      run: async () => {
        const note = await copyOf(source, { title, notebookId });
        if (notebookId !== undefined && notebookId !== note.content.notebookId) {
          await repository.updateNote(note.id, { notebookId });
          await repository.flush();
        }
        return describeNoteAfterChange(note);
      },
    };
  };

  const createNote: NoteTool = {
    name: "create_note",
    title: "Create a note",
    description: "Creates a note from a title and a Markdown body, or as a copy of another note, formatting and attachments included. A copy of a template is an ordinary note with the template's variables (such as @date) filled in; find templates with search_notes and isTemplate.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({
      title: { type: "string", description: "Required unless copyFromNoteId is given" },
      markdown: { type: "string", description: "The body as Markdown" },
      copyFromNoteId: { ...ID_SCHEMA, description: "Copy this note or template instead of giving markdown" },
      notebookId: { ...NULLABLE_ID_SCHEMA, description: "The notebook to put the note in, or null for none. Without it a copy stays in the notebook of the note it was copied from, and any other note is outside every notebook" },
    }),
    prepare: async (toolArguments) => {
      if (toolArguments.copyFromNoteId !== undefined) {
        return prepareCopy(noteOf(toolArguments, "copyFromNoteId"), toolArguments);
      }
      const title = optionalString(toolArguments, "title");
      if (title === undefined) {
        throw new NoteToolError("title is required");
      }
      const markdown = optionalString(toolArguments, "markdown") ?? "";
      const notebookId = notebookIdArgument(toolArguments) ?? null;
      // 読めない Markdown なら、メモを作る前に断る（題だけの空のメモを残さない）。
      const { blocks, problems } = await readMarkdown(markdown, importContext);
      const body = bodyDocumentOf(blocks);
      return {
        preview: { kind: "createNote", title, notebookName: notebookName(notebookId), characterCount: markdown.length },
        addedMarkdown: markdown,
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const note = await repository.createNote({ title, notebookId });
          writeBodyDocument(note.body, body);
          await repository.flush();
          return { ...describeNoteAfterChange(note), bodyRevision: bodyRevisionOf(note.body), warnings: markdownWarnings(problems) };
        },
      };
    },
  };

  const updateNote: NoteTool = {
    name: "update_note",
    title: "Change a note's title, notebook, due date or properties",
    description: "Changes the fields that are given and leaves the others as they are. Does not touch the body.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({ ...NOTE_ID_PROPERTY, ...NOTE_FIELD_PROPERTIES }, ["noteId"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      const edit = noteFieldEditOf(context, note, toolArguments);
      return {
        preview: { kind: "updateNote", noteId: note.id, title: titleOrFirstLine(note), changes: edit.shown },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          await applyNoteFieldEdit(context, note.id, edit);
          await repository.flush();
          return { ...describeNoteAfterChange(note), warnings: trashWarnings(note) };
        },
      };
    },
  };

  // たくさんのメモの、本文のほかの項目を変える。まとめて元に戻せるように記録する（1 件だけなら、まとめて変えたものに数えない）。
  const changeNotesInBulk = async (toolName: string, notes: LiveNote[], change: (note: LiveNote) => Promise<void>) => {
    const changeAll = async () => {
      for (const note of notes) {
        await change(note);
      }
      await repository.flush();
    };
    const recorded = notes.length === 1
      ? await changeAll()
      : await repository.recordBulkChange({ toolName, changedBy }, (changeNotes) => changeNotes({ noteIds: notes.map(({ id }) => id), changesBody: false }, changeAll));
    return { noteCount: notes.length, ...(recorded ? { bulkChangeId: recorded.bulkChangeId } : {}), notes: notes.slice(0, MAX_LISTED_NOTES).map(({ id }) => describeNote(repository.note(id)!)) };
  };

  const updateNotes: NoteTool = {
    name: "update_notes",
    title: "Change the titles, notebooks, due dates or properties of many notes",
    description: `Makes the changes of update_note to many notes in one call, for example to move or rename them. Nothing is changed when one of the updates is not valid. ${UNDO_HINT}`,
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({
      updates: { type: "array", description: "One entry for each note, with the fields to change", items: objectSchema({ ...NOTE_ID_PROPERTY, ...NOTE_FIELD_PROPERTIES }, ["noteId"]) },
    }, ["updates"]),
    prepare: async (toolArguments) => {
      const updates = toolArguments.updates as ToolArguments[];
      const notes = notesWithIds(context, updates.map(({ noteId }) => noteId as string));
      if (notes.length < updates.length) {
        throw new NoteToolError("a note appears more than once in updates; put all of its changes in one entry");
      }
      const edits = new Map(notes.map((note, index) => [note.id, noteFieldEditOf(context, note, updates[index]!)]));
      const { noteCount, titles } = noteListPreview(notes);
      return {
        preview: { kind: "updateNotes", noteCount, updates: titles.map((title, index) => ({ title, changes: edits.get(notes[index]!.id)!.shown })) },
        isCurrent: ALWAYS_CURRENT,
        run: () => changeNotesInBulk("update_notes", notes, (note) => applyNoteFieldEdit(context, note.id, edits.get(note.id)!)),
      };
    },
  };

  const mergeNotes: NoteTool = {
    name: "merge_notes",
    title: "Merge notes into one",
    description: `Adds the bodies of other notes to the end of a note, each under a heading with its title and with its formatting and attachments, and moves those notes to the trash. ${UNDO_HINT}`,
    category: "trash",
    destructiveHint: false,
    inputSchema: objectSchema({ ...NOTE_ID_PROPERTY, sourceNoteIds: { ...NOTE_IDS_SCHEMA, description: "The notes to add, in this order" } }, ["noteId", "sourceNoteIds"]),
    prepare: async (toolArguments) => {
      const target = noteOf(toolArguments);
      const sources = notesWithIds(context, toolArguments.sourceNoteIds as string[]);
      if (sources.some(({ id }) => id === target.id)) {
        throw new NoteToolError("a note cannot be merged into itself");
      }
      return {
        preview: { kind: "mergeNotes", noteId: target.id, title: titleOrFirstLine(target), ...noteListPreview(sources) },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const { bulkChangeId } = await repository.recordBulkChange({ toolName: "merge_notes", changedBy }, (changeNotes) =>
            changeNotes({ noteIds: [target.id, ...sources.map(({ id }) => id)], changesBody: true }, async () => {
              for (const source of sources) {
                await repository.mergeNoteInto(target.id, source.id);
              }
            }));
          return { ...describeNoteAfterChange(target), bulkChangeId, warnings: trashWarnings(target) };
        },
      };
    },
  };

  const moveNotesToTrash: NoteTool = {
    name: "move_notes_to_trash",
    title: "Move notes to the trash",
    description: "Moves notes to the trash. They can be brought back with restore_notes_from_trash.",
    category: "trash",
    destructiveHint: false,
    inputSchema: objectSchema({ noteIds: NOTE_IDS_SCHEMA }, ["noteIds"]),
    prepare: async (toolArguments) => {
      const notes = notesWithIds(context, toolArguments.noteIds as string[]);
      return {
        preview: notes.length === 1 ? { kind: "moveNoteToTrash", noteId: notes[0]!.id, title: titleOrFirstLine(notes[0]!) } : { kind: "moveNotesToTrash", ...noteListPreview(notes) },
        isCurrent: ALWAYS_CURRENT,
        run: () => changeNotesInBulk("move_notes_to_trash", notes, ({ id }) => repository.moveNoteToTrash(id)),
      };
    },
  };

  const restoreNotesFromTrash: NoteTool = {
    name: "restore_notes_from_trash",
    title: "Restore notes from the trash",
    description: "Brings notes back from the trash.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({ noteIds: NOTE_IDS_SCHEMA }, ["noteIds"]),
    prepare: async (toolArguments) => {
      const notes = notesWithIds(context, toolArguments.noteIds as string[]);
      return {
        preview: notes.length === 1 ? { kind: "restoreNoteFromTrash", noteId: notes[0]!.id, title: titleOrFirstLine(notes[0]!) } : { kind: "restoreNotesFromTrash", ...noteListPreview(notes) },
        isCurrent: ALWAYS_CURRENT,
        run: () => changeNotesInBulk("restore_notes_from_trash", notes, ({ id }) => repository.restoreNoteFromTrash(id)),
      };
    },
  };

  return [createNote, updateNote, updateNotes, mergeNotes, moveNotesToTrash, restoreNotesFromTrash];
}

// 完全な削除（元に戻せない）。MCP では設定で許したときだけ、チャットでは許可の設定に従って出す。
export function permanentDeleteTool(context: NoteToolContext): NoteTool {
  const { repository, noteOf } = context;
  return {
    name: "delete_note_permanently",
    title: "Delete a note permanently",
    description: "Deletes a note for good, on every device. This cannot be undone and the note's history is deleted too. Only notes already in the trash can be deleted.",
    category: "permanentDelete",
    destructiveHint: true,
    inputSchema: objectSchema(NOTE_ID_PROPERTY, ["noteId"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      if (note.content.trashedAt === null) {
        throw new NoteToolError("move the note to the trash first");
      }
      return {
        preview: { kind: "deleteNotePermanently", noteId: note.id, title: titleOrFirstLine(note) },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          await repository.removeNotePermanently(note.id);
          return { deletedNoteId: note.id };
        },
      };
    },
  };
}
