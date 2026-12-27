// MCP のリソース（クライアントの画面で、利用者が選んで会話に付けるもの）としての、メモと添付。
// URI は、本文の中のリンクと同じ書き方（sedum-note://note/<id>、sedum-note://attachment/<id>）。
// 一覧に並べるのはメモだけ。添付は、メモの中のリンクを読める。

import { bytesToBase64 } from "../../core/crypto/base64";
import { McpToolError, type McpResource, type McpResourceContents, type McpResourceProvider } from "../../core/mcp/mcpDefinition";
import { filterNotes } from "../../core/notes/noteFilter";
import { summarizeNote } from "../../core/notes/noteQueries";
import type { LiveNote } from "../../core/notes/noteRecords";
import { parseNoteSearchQuery } from "../../core/notes/noteSearchQuery";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { translate } from "../i18n/translate";
import { ATTACHMENT_HREF_PREFIX, bodyToMarkdown, NOTE_LINK_HREF_PREFIX } from "../markdown/markdownDocument";
import { markdownExportContextOf } from "../markdown/repositoryMarkdownContext";
import type { McpClient } from "../../core/vault/mcpSettings";
import { MAX_RETURNED_BYTES } from "../noteTools/attachmentTools";
import type { NoteToolRepository } from "../noteTools/noteToolRepository";
import { type McpCallReport, permissionsOf } from "./mcpNoteTools";

const PAGE_SIZE = 100;
const MARKDOWN_MIME_TYPE = "text/markdown";

// 記録に残す、リソースの読み取りの名前（MCP のメソッドの名前）。
const LIST_METHOD = "resources/list";
const READ_METHOD = "resources/read";

// メモを読むのを許可していないクライアントと、毎回確認するクライアントには、何も出さない（一覧はクライアントがつないだだけで
// 取りに来るので、そのたびに聞かない。確認しながら読むのは get_note で行う）。
const NO_RESOURCES: McpResourceProvider = { templates: [], list: async () => ({ resources: [] }), read: async () => null };

type McpNoteResourcesInput = { repository: NoteToolRepository; client: McpClient; reportCall: (report: McpCallReport) => void };

export function createMcpNoteResources({ repository, client, reportCall }: McpNoteResourcesInput): McpResourceProvider {
  if (permissionsOf(client).read !== "allow") {
    return NO_RESOURCES;
  }
  const describeNote = (note: LiveNote): McpResource => ({
    uri: `${NOTE_LINK_HREF_PREFIX}${note.id}`, name: (client.includesExcerpts ? titleOrFirstLine(note) : note.content.title) || translate("sidebar.untitled"), mimeType: MARKDOWN_MIME_TYPE, annotations: { lastModified: note.updatedAt },
  });
  const readNote = (uri: string, noteId: string): McpResourceContents | null => {
    const note = repository.note(noteId);
    if (!note || note.content.trashedAt !== null) {
      return null;
    }
    reportCall({ toolName: READ_METHOD, preview: { kind: "readNote", noteId, title: titleOrFirstLine(note) }, outcome: "done" });
    const markdown = bodyToMarkdown(note.body, markdownExportContextOf(repository));
    return { uri, mimeType: MARKDOWN_MIME_TYPE, text: note.content.title === "" ? markdown : `# ${note.content.title}\n\n${markdown}` };
  };
  const readAttachment = async (uri: string, attachmentId: string): Promise<McpResourceContents | null> => {
    const note = repository.notes().find(({ content }) => content.trashedAt === null && content.attachments.some(({ id }) => id === attachmentId));
    const attachment = note?.content.attachments.find(({ id }) => id === attachmentId);
    if (!note || !attachment) {
      return null;
    }
    if (attachment.byteLength > MAX_RETURNED_BYTES) {
      throw new McpToolError("this file is too large to return at once; the read_attachment tool returns it in parts");
    }
    const bytes = await repository.readAttachment(attachmentId);
    if (bytes === null) {
      throw new McpToolError("this file has not reached this device yet; it has to finish syncing first");
    }
    reportCall({ toolName: READ_METHOD, preview: { kind: "readAttachment", noteId: note.id, title: titleOrFirstLine(note), fileName: attachment.fileName }, outcome: "done" });
    return { uri, mimeType: attachment.mimeType, blob: bytesToBase64(bytes) };
  };
  return {
    templates: [
      { uriTemplate: `${NOTE_LINK_HREF_PREFIX}{noteId}`, name: "note", title: translate("mcp.resource.note"), mimeType: MARKDOWN_MIME_TYPE },
      { uriTemplate: `${ATTACHMENT_HREF_PREFIX}{attachmentId}`, name: "attachment", title: translate("mcp.resource.attachment") },
    ],
    // cursor は、次に返すメモの番号。
    list: async (cursor) => {
      const offset = cursor === undefined ? 0 : Number(cursor);
      if (!Number.isInteger(offset) || offset < 0) {
        return null;
      }
      const notes = filterNotes(repository.notes().map(summarizeNote), repository.notebooks(), { query: parseNoteSearchQuery(""), inTrash: false, isTemplate: false, includesInnerNotebooks: false }, "updatedAt");
      reportCall({ toolName: LIST_METHOD, preview: { kind: "searchNotes", query: null, notebookName: null, tag: null, inTrash: false }, outcome: "done" });
      const nextOffset = offset + PAGE_SIZE;
      return { resources: notes.slice(offset, nextOffset).map(({ note }) => describeNote(note)), ...(nextOffset < notes.length ? { nextCursor: String(nextOffset) } : {}) };
    },
    read: async (uri) => {
      // 本文の中のリンクには、ブロックの ID（#）や写真の幅（?）が続くことがある。
      const target = uri.split(/[?#]/)[0]!;
      if (target.startsWith(NOTE_LINK_HREF_PREFIX)) {
        return readNote(uri, target.slice(NOTE_LINK_HREF_PREFIX.length));
      }
      return target.startsWith(ATTACHMENT_HREF_PREFIX) ? readAttachment(uri, target.slice(ATTACHMENT_HREF_PREFIX.length)) : null;
    },
  };
}
