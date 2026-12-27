// たくさんのメモの本文の中の同じ文字を、まとめて置き換えるツール。

import { filterNotes } from "../../core/notes/noteFilter";
import { summarizeNote } from "../../core/notes/noteQueries";
import type { LiveNote } from "../../core/notes/noteRecords";
import { foldedTagName, parseNoteSearchQuery } from "../../core/notes/noteSearchQuery";
import type { BulkTextReplacer } from "./bulkTextReplacement";
import { UNDO_HINT } from "./bulkUndoTools";
import { DRY_RUN_SCHEMA } from "./noteBodyEdit";
import { NOTE_IDS_SCHEMA, notesWithIds } from "./noteLists";
import { type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { ID_SCHEMA, objectSchema, optionalBoolean, optionalString, requiredString } from "./toolArguments";
import { replaceTextInDocument, type TextReplacement } from "./textReplacement";

export function textReplacementTool(context: NoteToolContext, replaceTextInBulk: BulkTextReplacer): NoteTool {
  const { repository, notebookIdArgument } = context;
  const notesToSearch = (toolArguments: ToolArguments): LiveNote[] => {
    const tag = optionalString(toolArguments, "tag");
    const query = parseNoteSearchQuery("");
    const notes = toolArguments.noteIds === undefined ? repository.notes() : notesWithIds(context, toolArguments.noteIds as string[]);
    return filterNotes(notes.map(summarizeNote), repository.notebooks(), {
      query: tag === undefined ? query : { ...query, tags: [foldedTagName(tag)] },
      inTrash: false,
      notebookId: notebookIdArgument(toolArguments),
      includesInnerNotebooks: true,
    }, "updatedAt").map(({ note }) => note);
  };
  return {
    name: "replace_text_in_notes",
    title: "Replace text in many notes",
    description: `Replaces oldText with newText everywhere in the bodies of the notes that match every condition given (all notes when none is given, except those in the trash). It matches the text as the user sees it, upper and lower case included, and leaves formatting, links, attachments and titles alone. Run it with dryRun first to see how many places would change. ${UNDO_HINT}`,
    category: "edit",
    destructiveHint: true,
    inputSchema: objectSchema({
      oldText: { type: "string", description: "The text to look for, within one paragraph" },
      newText: { type: "string", description: "The text to put in its place, on one line. An empty string deletes oldText" },
      noteIds: { ...NOTE_IDS_SCHEMA, description: "Only these notes" },
      notebookId: { ...ID_SCHEMA, description: "Only notes in this notebook or in the notebooks inside it" },
      tag: { type: "string", description: "Only notes with this tag, with or without the #" },
      dryRun: DRY_RUN_SCHEMA,
    }, ["oldText", "newText"]),
    prepare: async (toolArguments) => {
      const replacement: TextReplacement = { oldText: requiredString(toolArguments, "oldText"), newText: requiredString(toolArguments, "newText") };
      if (replacement.oldText.trim() === "" || /\n/.test(`${replacement.oldText}${replacement.newText}`)) {
        throw new NoteToolError("oldText must not be blank, and neither text can contain a line break");
      }
      const dryRun = optionalBoolean(toolArguments, "dryRun") ?? false;
      return replaceTextInBulk({
        toolName: "replace_text_in_notes",
        notes: notesToSearch(toolArguments),
        replaceIn: (document) => replaceTextInDocument(document, replacement),
        dryRun,
        preview: (described) => ({ kind: dryRun ? "checkTextReplacement" : "replaceTextInNotes", ...replacement, ...described }),
      });
    },
  };
}
