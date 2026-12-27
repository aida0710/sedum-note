// メモの本文を、一番上のブロック（段落、見出し、箇条書き、表など）の番号で読む・直すツール。長いメモの一部だけを扱うときに使う。

import type { JSONContent } from "@tiptap/core";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { documentBlockMarkdowns } from "../markdown/markdownDocument";
import { type BlockRange, sectionAt, sectionNamed } from "./bodySections";
import { partialBodyRevisionOf } from "./bodyRevision";
import { bodyJsonOf } from "./documentJson";
import { bodyChangeTo, bodyDocumentOf, readMarkdown, rewrittenBlocks } from "./noteBodyChange";
import { BODY_REVISION_SCHEMA, DRY_RUN_SCHEMA, type NoteBodyEditor } from "./noteBodyEdit";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { boundedInteger, NOTE_ID_PROPERTY, objectSchema, optionalBoolean, optionalString } from "./toolArguments";

const EDIT_OPERATIONS = ["insertBefore", "insertAfter", "replace", "delete"] as const;
type EditOperation = (typeof EDIT_OPERATIONS)[number];

// firstBlockIndex と lastBlockIndex（無ければ fallbackLast）の範囲。
function blockRangeArgument(toolArguments: ToolArguments, blockCount: number, fallbackLast: (first: number) => number): BlockRange {
  const first = (toolArguments.firstBlockIndex as number | undefined) ?? 0;
  const last = (toolArguments.lastBlockIndex as number | undefined) ?? fallbackLast(first);
  if (first < 0 || last < first || last >= blockCount) {
    throw new NoteToolError(`there is no such range of blocks; the body has ${blockCount} blocks, numbered from 0 to ${blockCount - 1}`);
  }
  return { first, last };
}

export function noteBlocksReadTool({ noteOf, exportContext }: NoteToolContext): NoteTool {
  return {
    name: "get_note_blocks",
    title: "Read part of a note",
    description: "Returns the top-level blocks of a note's body (paragraphs, headings, lists, tables, ...) with their numbers, for reading or editing part of a long note. Give a heading to get only its section, or headingsOnly for an outline. Pass bodyRevision and the numbers to edit_note_blocks. When nextBlockIndex is present, more blocks follow.",
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({
      ...NOTE_ID_PROPERTY,
      heading: { type: "string", description: "Only the section under the heading with exactly this text, with the smaller headings inside it" },
      headingsOnly: { type: "boolean", description: "true returns only the headings, each with the last block of its section" },
      firstBlockIndex: { type: "integer", description: "The first block to return (default 0)" },
      lastBlockIndex: { type: "integer", description: "The last block to return, itself included (default: the last one)" },
      maxCharacters: { type: "integer", description: "Stop after about this many characters of Markdown (default: no limit)" },
    }, ["noteId"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      const heading = optionalString(toolArguments, "heading");
      const headingsOnly = optionalBoolean(toolArguments, "headingsOnly") ?? false;
      const maxCharacters = boundedInteger(toolArguments, "maxCharacters", { minimum: 1, maximum: Number.MAX_SAFE_INTEGER, fallback: Number.MAX_SAFE_INTEGER });
      return {
        preview: { kind: "readNoteBlocks", noteId: note.id, title: titleOrFirstLine(note) },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const blocks = bodyJsonOf(note.body).content ?? [];
          const range = heading === undefined ? blockRangeArgument(toolArguments, blocks.length, () => blocks.length - 1) : sectionNamed(blocks, heading);
          const { shown, nextBlockIndex } = describedBlocks({ blocks, range, headingsOnly, maxCharacters });
          return {
            noteId: note.id, title: note.content.title, bodyRevision: partialBodyRevisionOf(note.body), blockCount: blocks.length, blocks: shown,
            ...(nextBlockIndex === null ? {} : { nextBlockIndex }),
          };
        },
      };
    },
  };

  type DescribedBlock = { blockIndex: number; type: string; markdown: string; headingLevel?: number; sectionLastBlockIndex?: number };

  function describedBlocks({ blocks, range, headingsOnly, maxCharacters }: { blocks: JSONContent[]; range: BlockRange; headingsOnly: boolean; maxCharacters: number }) {
    const shown: DescribedBlock[] = [];
    let characterCount = 0;
    for (let blockIndex = range.first; blockIndex <= range.last; blockIndex += 1) {
      const block = blocks[blockIndex]!;
      const isHeading = block.type === "heading";
      if (headingsOnly && !isHeading) {
        continue;
      }
      if (characterCount >= maxCharacters) {
        return { shown, nextBlockIndex: blockIndex };
      }
      const markdown = documentBlockMarkdowns({ type: "doc", content: [block] }, exportContext)[0] ?? "";
      characterCount += markdown.length;
      shown.push({
        blockIndex, type: block.type ?? "", markdown,
        ...(isHeading ? { headingLevel: Number(block.attrs?.level ?? 1), sectionLastBlockIndex: sectionAt(blocks, blockIndex).last } : {}),
      });
    }
    return { shown, nextBlockIndex: null };
  }
}

export function noteBlocksEditTool({ noteOf, exportContext, importContext }: NoteToolContext, editNoteBody: NoteBodyEditor): NoteTool {
  return {
    name: "edit_note_blocks",
    title: "Insert, replace or delete blocks of a note",
    description: "Changes the top-level blocks that get_note_blocks numbered, and leaves the others as they are. To change a whole section, use the heading's blockIndex and sectionLastBlockIndex. The numbers shift after an insertion or deletion, so read the blocks again before the next edit unless you only work further up.",
    category: "edit",
    destructiveHint: true,
    inputSchema: objectSchema({
      ...NOTE_ID_PROPERTY,
      bodyRevision: BODY_REVISION_SCHEMA,
      operation: { type: "string", enum: EDIT_OPERATIONS },
      firstBlockIndex: { type: "integer", description: "The block to work on" },
      lastBlockIndex: { type: "integer", description: "For replace and delete, the last block of the range, itself included (default: firstBlockIndex)" },
      markdown: { type: "string", description: "What to insert, or to put in place of the range. Not used by delete" },
      dryRun: DRY_RUN_SCHEMA,
    }, ["noteId", "bodyRevision", "operation", "firstBlockIndex"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      const operation = toolArguments.operation as EditOperation;
      const markdown = optionalString(toolArguments, "markdown");
      if (operation !== "delete" && markdown === undefined) {
        throw new NoteToolError(`${operation} needs markdown`);
      }
      return editNoteBody({
        note,
        toolArguments,
        preview: (described) => ({ kind: "replaceNoteBody", ...described }),
        createChange: async () => {
          const blocks = bodyJsonOf(note.body).content ?? [];
          const range = blockRangeArgument(toolArguments, blocks.length, (first) => first);
          const { blocks: written, problems } = await editedBlocks(operation, blocks.slice(range.first, range.last + 1), markdown ?? "");
          const newDocument = bodyDocumentOf([...blocks.slice(0, range.first), ...written, ...blocks.slice(range.last + 1)]);
          return bodyChangeTo({ body: note.body, newDocument, exportContext, problems });
        },
      });
    },
  };

  // 範囲のブロックを、直したあとのブロックにする。
  async function editedBlocks(operation: EditOperation, blocks: JSONContent[], markdown: string) {
    if (operation === "delete") {
      return { blocks: [], problems: [] };
    }
    if (operation === "replace") {
      return rewrittenBlocks({ blocks, markdown, exportContext, importContext });
    }
    const inserted = await readMarkdown(markdown, importContext, "drop");
    return { ...inserted, blocks: operation === "insertBefore" ? [...inserted.blocks, ...blocks] : [...blocks, ...inserted.blocks] };
  }
}
