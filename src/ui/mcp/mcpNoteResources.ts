// MCP のリソース（クライアントの画面で、利用者が選んで会話に付けるもの）としての、メモと添付。
// URI は、本文の中のリンクと同じ書き方（sedum-note://note/<id>、sedum-note://attachment/<id>）。
// 一覧に並べるのはメモだけ。添付は、メモの中のリンクを読める。

import { bytesToBase64 } from "../../core/crypto/base64";
import { McpToolError, type McpResource, type McpResourceContents, type McpResourceProvider } from "../../core/mcp/mcpServer";
import { filterNotes } from "../../core/notes/noteFilter";
import { summarizeNote } from "../../core/notes/noteQueries";
import type { LiveNote } from "../../core/notes/noteRecords";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { parseNoteSearchQuery } from "../../core/notes/noteSearchQuery";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { translate } from "../i18n/translate";
import { ATTACHMENT_HREF_PREFIX, bodyToMarkdown, NOTE_LINK_HREF_PREFIX } from "../markdown/markdownDocument";
import { markdownExportContextOf } from "../markdown/repositoryMarkdownContext";
import { MAX_RETURNED_BYTES } from "../noteTools/attachmentTools";

const PAGE_SIZE = 100;
const MARKDOWN_MIME_TYPE = "text/markdown";

export function createMcpNoteResources(repository: NoteRepository): McpResourceProvider {
  const describeNote = (note: LiveNote): McpResource => ({
    uri: `${NOTE_LINK_HREF_PREFIX}${note.id}`, name: titleOrFirstLine(note) || translate("sidebar.untitled"), mimeType: MARKDOWN_MIME_TYPE, annotations: { lastModified: note.updatedAt },
  });
  const readNote = (uri: string, noteId: string): McpResourceContents | null => {
    const note = repository.note(noteId);
    if (!note || note.content.trashedAt !== null) {
      return null;
    }
    const markdown = bodyToMarkdown(note.body, markdownExportContextOf(repository));
    return { uri, mimeType: MARKDOWN_MIME_TYPE, text: note.content.title === "" ? markdown : `# ${note.content.title}\n\n${markdown}` };
  };
  const readAttachment = async (uri: string, attachmentId: string): Promise<McpResourceContents | null> => {
    const attachment = repository.notes().flatMap(({ content }) => (content.trashedAt === null ? content.attachments : [])).find(({ id }) => id === attachmentId);
    if (!attachment) {
      return null;
    }
    if (attachment.byteLength > MAX_RETURNED_BYTES) {
      throw new McpToolError("this file is too large to return at once; the read_attachment tool returns it in parts");
    }
    const bytes = await repository.readAttachment(attachmentId);
    if (bytes === null) {
      throw new McpToolError("this file has not reached this device yet; it has to finish syncing first");
    }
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
