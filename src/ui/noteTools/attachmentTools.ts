// メモの添付（写真とファイル）のツール（一覧、中身を読む、足す、名前・写真の幅・配置を変える）。

import type { JSONContent } from "@tiptap/core";
import type { VersionChangedBy } from "../../core/local/localStore";
import { base64ToBytes, bytesToBase64 } from "../../core/crypto/base64";
import { ATTACHMENT_FILE_NODE, ATTACHMENT_IMAGE_NODE } from "../../core/notes/bodyText";
import { filterNotes } from "../../core/notes/noteFilter";
import { summarizeNote } from "../../core/notes/noteQueries";
import type { AttachmentReference, LiveNote } from "../../core/notes/noteRecords";
import { parseNoteSearchQuery } from "../../core/notes/noteSearchQuery";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { foldForSearch } from "../../core/notes/searchTextFolding";
import { MAX_ATTACHMENT_BYTES } from "../editor/attachFiles";
import { type AttachmentPreviewKind, attachmentPreviewKindOf } from "../editor/attachmentPreviewKind";
import { attachmentNameProblem, renamedAttachmentName } from "../editor/attachmentRename";
import { IMAGE_ALIGNMENTS, MIN_IMAGE_WIDTH } from "../editor/imageResize";
import { pdfText } from "../editor/pdfLibrary";
import { decodeTextFile } from "../editor/textPreview";
import { documentToMarkdown } from "../markdown/markdownDocument";
import { mimeTypeOfFileName } from "../markdown/mimeTypeOfFileName";
import { insertionIndex } from "./bodySections";
import { insertBodyBlocks } from "./bodyWriter";
import { bodyJsonOf } from "./documentJson";
import { bodyChangeTo } from "./noteBodyChange";
import { DRY_RUN_SCHEMA, type NoteBodyEditor } from "./noteBodyEdit";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, NoteToolMedia, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { textPartOf, textRangeArgument } from "./textPart";
import { boundedInteger, ID_SCHEMA, NOTE_ID_PROPERTY, objectSchema, optionalBoolean, optionalString, requiredString } from "./toolArguments";

const ATTACHMENT_KINDS = ["image", "pdf", "audio", "video", "text", "other"] as const;
type AttachmentKind = "image" | AttachmentPreviewKind | "other";

const LIST_LIMIT = { minimum: 1, maximum: 200, fallback: 50 };
// 中身をそのまま（base64 で）返すときの、1 回の大きさの上限。MCP の結果は全部をメモリに載せて 1 回で渡すので、大きなものは分けて渡す。
const MAX_RETURNED_BYTES = 4 * 1024 * 1024;

const ATTACHMENT_ID_SCHEMA = { ...ID_SCHEMA, description: "The attachmentId from list_attachments, or the <id> of a sedum-note://attachment/<id> link" };

const attachmentKindOf = (attachment: AttachmentReference): AttachmentKind => (attachment.mimeType.startsWith("image/") ? "image" : attachmentPreviewKindOf(attachment) ?? "other");

const describeAttachment = (attachment: AttachmentReference) => ({
  attachmentId: attachment.id, fileName: attachment.fileName, mimeType: attachment.mimeType, kind: attachmentKindOf(attachment), byteLength: attachment.byteLength,
});

export type AttachmentToolOptions = {
  changedBy: VersionChangedBy;
  // ツールを使うものへ、ファイルの中身をそのまま渡せるか。渡せなければ、文字のファイルと PDF の文字だけを渡す。
  passesFileContents: boolean;
};

export function attachmentTools(context: NoteToolContext, editNoteBody: NoteBodyEditor, { changedBy, passesFileContents }: AttachmentToolOptions): NoteTool[] {
  const { repository, noteOf, notebookIdArgument, describeNoteAfterChange, trashWarnings, exportContext } = context;

  const notesToList = (toolArguments: ToolArguments): LiveNote[] => {
    const givenNote = toolArguments.noteId === undefined ? null : noteOf(toolArguments);
    const filter = {
      query: parseNoteSearchQuery(""),
      inTrash: givenNote !== null && givenNote.content.trashedAt !== null,
      notebookId: notebookIdArgument(toolArguments),
      includesInnerNotebooks: true,
      hasAttachments: true,
    };
    return filterNotes((givenNote ? [givenNote] : repository.notes()).map(summarizeNote), repository.notebooks(), filter, "updatedAt").map(({ note }) => note);
  };
  const attachmentOf = (toolArguments: ToolArguments): { attachment: AttachmentReference; note: LiveNote } => {
    const attachmentId = requiredString(toolArguments, "attachmentId");
    for (const note of repository.notes()) {
      const attachment = note.content.attachments.find(({ id }) => id === attachmentId);
      if (attachment) {
        return { attachment, note };
      }
    }
    throw new NoteToolError("there is no attachment with that id");
  };
  const readBytes = async (attachment: AttachmentReference): Promise<Uint8Array> => {
    const bytes = await repository.readAttachment(attachment.id);
    if (bytes === null) {
      throw new NoteToolError("this file has not reached this device yet; it has to finish syncing first");
    }
    return bytes;
  };

  const listAttachments: NoteTool = {
    name: "list_attachments",
    title: "List attachments",
    description: "Lists the images and files in the notes that match every condition given (all notes when none is given, except those in the trash), most recently updated note first. When more match than were returned, nextOffset is the offset for the next page.",
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({
      noteId: { ...ID_SCHEMA, description: "Only the attachments of this note" },
      notebookId: { ...ID_SCHEMA, description: "Only notes in this notebook or in the notebooks inside it" },
      kind: { type: "string", enum: ATTACHMENT_KINDS },
      fileName: { type: "string", description: "Only files whose name contains this" },
      offset: { type: "integer", description: "How many attachments to skip (default 0)" },
      limit: { type: "integer", description: `How many to return, ${LIST_LIMIT.minimum} to ${LIST_LIMIT.maximum} (default ${LIST_LIMIT.fallback})` },
    }),
    prepare: async (toolArguments) => {
      const notes = notesToList(toolArguments);
      const fileName = foldForSearch(optionalString(toolArguments, "fileName") ?? "");
      const offset = boundedInteger(toolArguments, "offset", { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, fallback: 0 });
      const nextOffset = offset + boundedInteger(toolArguments, "limit", LIST_LIMIT);
      return {
        preview: { kind: "listAttachments" },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const found = notes
            .flatMap((note) => note.content.attachments.map((attachment) => ({ ...describeAttachment(attachment), noteId: note.id, noteTitle: titleOrFirstLine(note) })))
            .filter((attachment) => (toolArguments.kind === undefined || attachment.kind === toolArguments.kind) && foldForSearch(attachment.fileName).includes(fileName));
          return { totalCount: found.length, attachments: found.slice(offset, nextOffset), ...(nextOffset < found.length ? { nextOffset } : {}) };
        },
      };
    },
  };

  const readAsText = async (attachment: AttachmentReference): Promise<string | null> => {
    const kind = attachmentKindOf(attachment);
    if (kind === "text") {
      return decodeTextFile(await readBytes(attachment));
    }
    return kind === "pdf" ? pdfText(await readBytes(attachment)) : null;
  };
  const readAsBase64 = async (attachment: AttachmentReference, toolArguments: ToolArguments) => {
    const bytes = await readBytes(attachment);
    const offset = boundedInteger(toolArguments, "offset", { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, fallback: 0 });
    const nextOffset = offset + MAX_RETURNED_BYTES;
    return { ...describeAttachment(attachment), offset, totalBytes: bytes.length, base64: bytesToBase64(bytes.subarray(offset, nextOffset)), ...(nextOffset < bytes.length ? { nextOffset } : {}) };
  };
  const readAttachment: NoteTool = {
    name: "read_attachment",
    title: "Read an attachment",
    description: passesFileContents
      ? "Returns what is in an attached file: the text of a text file or a PDF, or an image to look at. For any other file, or to save a file as it is, use format \"base64\". A long text or a large file comes in parts: when nextOffset is present, call again with offset set to it."
      : "Returns the text of an attached text file or PDF. Images, audio and video cannot be read. A long text can come in parts: when truncated is true, call again with offset set to nextOffset.",
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({
      attachmentId: ATTACHMENT_ID_SCHEMA,
      ...(passesFileContents ? { format: { type: "string", enum: ["content", "base64"], description: "content (default), or base64: the bytes of the file" } } : {}),
      offset: { type: "integer", description: `Where to start reading, in characters of the text${passesFileContents ? ", or in bytes with base64" : ""} (default 0)` },
      maxCharacters: { type: "integer", description: "The most characters of the text to return (default: the whole text)" },
    }, ["attachmentId"]),
    prepare: async (toolArguments) => {
      const { attachment, note } = attachmentOf(toolArguments);
      return {
        preview: { kind: "readAttachment", noteId: note.id, title: titleOrFirstLine(note), fileName: attachment.fileName },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          if (toolArguments.format === "base64") {
            return readAsBase64(attachment, toolArguments);
          }
          const text = await readAsText(attachment);
          if (text !== null) {
            const { part, ...rest } = textPartOf(text, textRangeArgument(toolArguments));
            return { ...describeAttachment(attachment), text: part, ...rest, ...(text === "" ? { warnings: ["there is no text in this file; a scanned PDF holds only pictures"] } : {}) };
          }
          if (!passesFileContents || attachmentKindOf(attachment) !== "image") {
            throw new NoteToolError(`${attachment.fileName} is not a text file or a PDF${passesFileContents ? ' or an image; use format "base64" for its bytes' : ""}`);
          }
          const bytes = await readBytes(attachment);
          if (bytes.length > MAX_RETURNED_BYTES) {
            throw new NoteToolError('this image is too large to return at once; use format "base64", which returns it in parts');
          }
          return new NoteToolMedia(describeAttachment(attachment), { mimeType: attachment.mimeType, bytes });
        },
      };
    },
  };

  const newFileBytes = (toolArguments: ToolArguments): Uint8Array => {
    const [text, base64] = [optionalString(toolArguments, "text"), optionalString(toolArguments, "base64")];
    if ((text === undefined) === (base64 === undefined)) {
      throw new NoteToolError(passesFileContents ? "pass either text or base64" : "text is required");
    }
    if (text !== undefined) {
      return new TextEncoder().encode(text);
    }
    try {
      return base64ToBytes(base64!.replace(/\s/g, ""));
    } catch {
      throw new NoteToolError("base64 is not valid base64");
    }
  };
  const fileNameArgument = (toolArguments: ToolArguments): string | undefined => {
    const fileName = optionalString(toolArguments, "fileName");
    if (fileName !== undefined && attachmentNameProblem(fileName) !== null) {
      throw new NoteToolError("fileName must not be empty and must not contain / or \\");
    }
    return fileName;
  };
  const addAttachment: NoteTool = {
    name: "add_attachment",
    title: "Attach a file",
    description: "Creates a file from the given contents and attaches it to a note: at the end of the body, or in the section under a heading. An image is shown in the note, any other file as a file.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({
      ...NOTE_ID_PROPERTY,
      fileName: { type: "string", description: "With its extension, which decides the type of the file" },
      text: { type: "string", description: "The contents of a text file" },
      ...(passesFileContents ? { base64: { type: "string", description: "The contents of any other file, as base64" } } : {}),
      heading: { type: "string", description: "Put it in the section under the heading with exactly this text" },
      atStart: { type: "boolean", description: "true puts it at the start instead of the end: the top of the body, or right under the heading" },
    }, ["noteId", "fileName"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      const fileName = fileNameArgument(toolArguments)!.trim();
      const bytes = newFileBytes(toolArguments);
      if (bytes.length > MAX_ATTACHMENT_BYTES) {
        throw new NoteToolError(`a file can be at most ${MAX_ATTACHMENT_BYTES} bytes`);
      }
      const place = { heading: optionalString(toolArguments, "heading"), atStart: optionalBoolean(toolArguments, "atStart") ?? false };
      const blocksNow = () => bodyJsonOf(note.body).content ?? [];
      // 見出しが無ければ、ファイルを保存する前に断る。
      insertionIndex(blocksNow(), place);
      return {
        preview: { kind: "addAttachment", noteId: note.id, title: titleOrFirstLine(note), fileName },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const attachment = await repository.storeAttachment({ bytes, mimeType: mimeTypeOfFileName(fileName), fileName });
          await repository.captureVersionBeforeChange(note.id);
          const blocks = blocksNow();
          const index = insertionIndex(blocks, place);
          const block = attachmentBlock(attachment);
          // 本文の終わりに置くときは、画面で添付したときと同じく、続きを書ける段落を後ろに置く。
          insertBodyBlocks(note.body, index, index === blocks.length ? [block, { type: "paragraph" }] : [block]);
          await repository.captureVersionAfterChange(note.id, changedBy);
          return { ...describeNoteAfterChange(note), ...describeAttachment(attachment), markdown: documentToMarkdown({ type: "doc", content: [block] }, exportContext), warnings: trashWarnings(note) };
        },
      };
    },
  };

  const updateAttachment: NoteTool = {
    name: "update_attachment",
    title: "Rename an attachment or lay out an image",
    description: "Changes the file name of an attachment in a note, or the width and alignment of an image, and leaves the rest as it is. To take an attachment out of a note, delete its block with edit_note_blocks.",
    category: "edit",
    destructiveHint: false,
    inputSchema: objectSchema({
      ...NOTE_ID_PROPERTY,
      attachmentId: ATTACHMENT_ID_SCHEMA,
      fileName: { type: "string", description: "The new name. Without an extension it keeps the one it has" },
      width: { type: ["integer", "null"], description: `The width of the image in pixels, at least ${MIN_IMAGE_WIDTH}, or null to fit the page` },
      alignment: { type: "string", enum: IMAGE_ALIGNMENTS },
      dryRun: DRY_RUN_SCHEMA,
    }, ["noteId", "attachmentId"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      const attachment = note.content.attachments.find(({ id }) => id === toolArguments.attachmentId);
      if (!attachment) {
        throw new NoteToolError("there is no attachment with that id in this note");
      }
      const { width, alignment } = toolArguments as { width?: number | null; alignment?: string };
      if ((width !== undefined || alignment !== undefined) && attachmentKindOf(attachment) !== "image") {
        throw new NoteToolError("only an image has a width and an alignment");
      }
      const typedName = fileNameArgument(toolArguments);
      const fileName = typedName === undefined ? attachment.fileName : renamedAttachmentName({ currentName: attachment.fileName, typedName });
      const changes = {
        fileName,
        ...(width === undefined ? {} : { width: width === null ? null : Math.max(MIN_IMAGE_WIDTH, width) }),
        ...(alignment === undefined ? {} : { align: alignment }),
      };
      return editNoteBody({
        note,
        toolArguments,
        preview: (described) => ({ kind: "updateAttachment", ...described, fileName: attachment.fileName, newFileName: fileName }),
        createChange: async () => bodyChangeTo({ body: note.body, newDocument: withAttachmentChanged(bodyJsonOf(note.body), attachment.id, changes), exportContext }),
        describeMore: () => ({ attachmentId: attachment.id, fileName }),
      });
    },
  };

  return [listAttachments, readAttachment, addAttachment, updateAttachment];
}

function attachmentBlock({ id, fileName, mimeType, byteLength }: AttachmentReference): JSONContent {
  return { type: mimeType.startsWith("image/") ? ATTACHMENT_IMAGE_NODE : ATTACHMENT_FILE_NODE, attrs: { attachmentId: id, fileName, mimeType, byteLength } };
}

function withAttachmentChanged(node: JSONContent, attachmentId: string, changes: Record<string, unknown>): JSONContent {
  if (node.attrs?.attachmentId === attachmentId) {
    return { ...node, attrs: { ...node.attrs, ...changes } };
  }
  return { ...node, ...(node.content ? { content: node.content.map((child) => withAttachmentChanged(child, attachmentId, changes)) } : {}) };
}
