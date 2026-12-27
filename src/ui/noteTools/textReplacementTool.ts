// たくさんのメモの本文の中の同じ文字を、まとめて置き換えるツール。変えるメモごとに、前と後の状態を履歴に残す。

import type { VersionChangedBy } from "../../core/local/localStore";
import { filterNotes } from "../../core/notes/noteFilter";
import { summarizeNote } from "../../core/notes/noteQueries";
import type { LiveNote } from "../../core/notes/noteRecords";
import { foldedTagName, parseNoteSearchQuery } from "../../core/notes/noteSearchQuery";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { bodyRevisionOf } from "./bodyRevision";
import { bodyJsonOf } from "./documentJson";
import { applyBodyChange, bodyChangeTo } from "./noteBodyChange";
import { DRY_RUN_SCHEMA } from "./noteBodyEdit";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { ID_SCHEMA, objectSchema, optionalBoolean, optionalString, requiredString } from "./toolArguments";
import { replaceTextInDocument, type TextReplacement } from "./textReplacement";

// 結果に並べるメモの数の上限。件数は全部を数える。
const MAX_LISTED_NOTES = 100;
// 会話の中のカードに並べる、メモのタイトルの数。
const MAX_PREVIEW_TITLES = 20;

type PlannedReplacement = { note: LiveNote; revision: string; replacementCount: number };

export function textReplacementTool({ repository, notebookIdArgument, exportContext }: NoteToolContext, changedBy: VersionChangedBy): NoteTool {
  const notesToSearch = (toolArguments: ToolArguments): LiveNote[] => {
    const tag = optionalString(toolArguments, "tag");
    const query = parseNoteSearchQuery("");
    const found = filterNotes(repository.notes().map(summarizeNote), repository.notebooks(), {
      query: tag === undefined ? query : { ...query, tags: [foldedTagName(tag)] },
      inTrash: false,
      notebookId: notebookIdArgument(toolArguments),
      includesInnerNotebooks: true,
    }, "updatedAt").map(({ note }) => note);
    const noteIds = toolArguments.noteIds as string[] | undefined;
    const missing = noteIds?.find((noteId) => !repository.note(noteId));
    if (missing !== undefined) {
      throw new NoteToolError(`there is no note with the id ${missing}`);
    }
    return noteIds === undefined ? found : found.filter(({ id }) => noteIds.includes(id));
  };
  const replace = async (note: LiveNote, replacement: TextReplacement): Promise<number> => {
    await repository.captureVersionBeforeChange(note.id);
    // 履歴に残すのを待つ間に本文が変わっていても、今の本文で探し直すので、書いている途中の編集は消えない。
    const { document, replacementCount } = replaceTextInDocument(bodyJsonOf(note.body), replacement);
    if (replacementCount > 0) {
      applyBodyChange(note.body, bodyChangeTo({ body: note.body, newDocument: document, exportContext }));
      await repository.captureVersionAfterChange(note.id, changedBy);
    }
    return replacementCount;
  };
  return {
    name: "replace_text_in_notes",
    title: "Replace text in many notes",
    description: "Replaces oldText with newText everywhere in the bodies of the notes that match every condition given (all notes when none is given, except those in the trash). It matches the text as the user sees it, upper and lower case included, and leaves formatting, links, attachments and titles alone. Run it with dryRun first to see how many places would change. Each changed note keeps its previous body in its history.",
    category: "edit",
    destructiveHint: true,
    inputSchema: objectSchema({
      oldText: { type: "string", description: "The text to look for, within one paragraph" },
      newText: { type: "string", description: "The text to put in its place, on one line. An empty string deletes oldText" },
      noteIds: { type: "array", items: ID_SCHEMA, description: "Only these notes" },
      notebookId: { ...ID_SCHEMA, description: "Only notes in this notebook or in the notebooks inside it" },
      tag: { type: "string", description: "Only notes with this tag, with or without the #" },
      dryRun: DRY_RUN_SCHEMA,
    }, ["oldText", "newText"]),
    prepare: async (toolArguments) => {
      const replacement: TextReplacement = { oldText: requiredString(toolArguments, "oldText"), newText: requiredString(toolArguments, "newText") };
      if (replacement.oldText.trim() === "" || /\n/.test(`${replacement.oldText}${replacement.newText}`)) {
        throw new NoteToolError("oldText must not be blank, and neither text can contain a line break");
      }
      const planned = notesToSearch(toolArguments)
        .map((note): PlannedReplacement => ({ note, revision: bodyRevisionOf(note.body), replacementCount: replaceTextInDocument(bodyJsonOf(note.body), replacement).replacementCount }))
        .filter(({ replacementCount }) => replacementCount > 0);
      const describeResult = (replaced: Array<Pick<PlannedReplacement, "note" | "replacementCount">>) => ({
        noteCount: replaced.length,
        replacementCount: replaced.reduce((total, { replacementCount }) => total + replacementCount, 0),
        notes: replaced.slice(0, MAX_LISTED_NOTES).map(({ note, replacementCount }) => ({ noteId: note.id, title: titleOrFirstLine(note), replacementCount })),
      });
      const { noteCount, replacementCount, notes } = describeResult(planned);
      const preview = { ...replacement, noteCount, replacementCount, titles: notes.slice(0, MAX_PREVIEW_TITLES).map(({ title }) => title) };
      if (optionalBoolean(toolArguments, "dryRun")) {
        return { preview: { kind: "checkTextReplacement", ...preview }, changesNothing: true, isCurrent: ALWAYS_CURRENT, run: async () => ({ dryRun: true, noteCount, replacementCount, notes }) };
      }
      return {
        preview: { kind: "replaceTextInNotes", ...preview },
        isCurrent: () => planned.every(({ note, revision }) => repository.note(note.id)?.body === note.body && bodyRevisionOf(note.body) === revision),
        run: () => repository.holdChangeNotifications(async () => {
          const replaced: Array<Pick<PlannedReplacement, "note" | "replacementCount">> = [];
          for (const { note } of planned) {
            replaced.push({ note, replacementCount: await replace(note, replacement) });
          }
          return describeResult(replaced.filter((entry) => entry.replacementCount > 0));
        }),
      };
    },
  };
}
