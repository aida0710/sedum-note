// メモの本文を Markdown で直すツール（足す、一部の文字を置き換える、全体を差し替える）。直した所だけを書く（noteBodyChange.ts）。

import type { VersionChangedBy } from "../../core/local/localStore";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { ATTACHMENT_HREF_PREFIX } from "../markdown/markdownDocument";
import { insertionIndex } from "./bodySections";
import { insertBodyBlocks } from "./bodyWriter";
import { bodyJsonOf } from "./documentJson";
import { markdownWarnings } from "./markdownWarnings";
import { createBodyChangeProposal, readMarkdown } from "./noteBodyChange";
import { BODY_REVISION_SCHEMA, createBodyRevisionCheck, DRY_RUN_SCHEMA, type NoteBodyEditor, OPTIONAL_BODY_REVISION_SCHEMA, wholeBodyRevisionArgument } from "./noteBodyEdit";
import { type NoteTool, NoteToolError } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { NOTE_ID_PROPERTY, objectSchema, optionalBoolean, optionalString, requiredString } from "./toolArguments";

export function noteBodyTools(context: NoteToolContext, editNoteBody: NoteBodyEditor, changedBy: VersionChangedBy): NoteTool[] {
  const { repository, noteOf, describeNoteAfterChange, trashWarnings, markdownOf, exportContext, importContext } = context;
  return [
    {
      name: "append_to_note",
      title: "Append to a note",
      description: "Adds Markdown to a note's body without changing what is already there: at the end, or at the end of the section under a heading. Prefer this over replace_note_body when only adding.",
      category: "edit",
      destructiveHint: false,
      inputSchema: objectSchema({
        ...NOTE_ID_PROPERTY,
        markdown: { type: "string" },
        heading: { type: "string", description: "Add to the section under the heading with exactly this text, instead of to the whole body" },
        atStart: { type: "boolean", description: "true adds at the start instead of the end: the top of the body, or right under the heading" },
        bodyRevision: OPTIONAL_BODY_REVISION_SCHEMA,
      }, ["noteId", "markdown"]),
      prepare: async (toolArguments) => {
        const note = noteOf(toolArguments);
        const markdown = requiredString(toolArguments, "markdown");
        const place = { heading: optionalString(toolArguments, "heading"), atStart: optionalBoolean(toolArguments, "atStart") ?? false };
        const revision = createBodyRevisionCheck(note, optionalString(toolArguments, "bodyRevision"));
        revision.ensureCurrent();
        const indexNow = () => insertionIndex(bodyJsonOf(note.body).content ?? [], place);
        // 見出しが無ければ、聞く前に断る。
        indexNow();
        const { blocks, problems } = await readMarkdown(markdown, importContext, "drop");
        return {
          preview: { kind: "appendToNote", noteId: note.id, title: titleOrFirstLine(note), characterCount: markdown.length, ...place },
          addedMarkdown: markdown,
          isCurrent: revision.isCurrent,
          run: async () => {
            await repository.captureVersionBeforeChange(note.id);
            revision.ensureCurrent();
            insertBodyBlocks(note.body, indexNow(), blocks);
            const newRevision = revision.newRevision();
            await repository.captureVersionAfterChange(note.id, changedBy);
            return { ...describeNoteAfterChange(note), ...newRevision, warnings: [...trashWarnings(note), ...markdownWarnings(problems)] };
          },
        };
      },
    },
    {
      name: "edit_note_text",
      title: "Replace part of a note",
      description: "Replaces oldText with newText in a note's body, both as Markdown. The simplest way to change a few words, a line or a passage, without sending the whole body. oldText must be copied exactly from the Markdown that get_note returns, and must appear exactly once unless replaceAll is true.",
      category: "edit",
      destructiveHint: true,
      inputSchema: objectSchema({
        ...NOTE_ID_PROPERTY,
        oldText: { type: "string", description: "The Markdown to replace. Add the text around it when it would appear more than once" },
        newText: { type: "string", description: "The Markdown to put in its place. An empty string deletes oldText" },
        replaceAll: { type: "boolean", description: "true replaces every place where oldText appears" },
        bodyRevision: OPTIONAL_BODY_REVISION_SCHEMA,
        dryRun: DRY_RUN_SCHEMA,
      }, ["noteId", "oldText", "newText"]),
      prepare: async (toolArguments) => {
        const note = noteOf(toolArguments);
        const [oldText, newText] = [requiredString(toolArguments, "oldText"), requiredString(toolArguments, "newText")];
        const pieces = oldText === "" ? [] : markdownOf(note).split(oldText);
        const count = pieces.length - 1;
        if (count < 1) {
          throw new NoteToolError(oldText === "" ? "oldText must not be empty" : "oldText is not in the body; copy it exactly from the markdown that get_note returns, with its line breaks and backslashes");
        }
        if (count > 1 && !optionalBoolean(toolArguments, "replaceAll")) {
          throw new NoteToolError(`oldText appears ${count} times; add the text around it so that it appears once, or set replaceAll`);
        }
        return editNoteBody({
          note,
          toolArguments,
          preview: (described) => ({ kind: "replaceNoteBody", ...described }),
          createChange: () => createBodyChangeProposal({ body: note.body, markdown: pieces.join(newText), exportContext, importContext }),
          describeMore: () => ({ replacementCount: count }),
        });
      },
    },
    {
      name: "replace_note_body",
      title: "Replace a note's body",
      description: `Replaces the whole body with the given Markdown, as returned by get_note with your changes made. Only what differs is rewritten, so the rest keeps formatting that Markdown cannot show (text colors, table column widths, merged cells, columns). The previous body is kept in the note's history on this device. Attachments stay only if their ${ATTACHMENT_HREF_PREFIX}<id> links are kept. A " ^id" mark at the end of a line is the ID that links from other notes point to; keep it on its block, or those links lose their target. The result lists what changed, and the attachments and formatting that were lost. Use dryRun to see that without writing.`,
      category: "edit",
      destructiveHint: true,
      inputSchema: objectSchema({
        ...NOTE_ID_PROPERTY,
        markdown: { type: "string", description: "The complete new body" },
        bodyRevision: BODY_REVISION_SCHEMA,
        dryRun: DRY_RUN_SCHEMA,
      }, ["noteId", "markdown", "bodyRevision"]),
      prepare: async (toolArguments) => {
        const note = noteOf(toolArguments);
        const markdown = requiredString(toolArguments, "markdown");
        wholeBodyRevisionArgument(toolArguments);
        return editNoteBody({
          note,
          toolArguments,
          preview: (described) => ({ kind: "replaceNoteBody", ...described }),
          createChange: () => createBodyChangeProposal({ body: note.body, markdown, exportContext, importContext }),
        });
      },
    },
  ];
}
