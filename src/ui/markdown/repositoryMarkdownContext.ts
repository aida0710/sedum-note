// メモの本文を、ファイルに書き出さずに Markdown でやり取りするとき（MCP、アプリ内の AI）の、リンクの扱い。
// 添付は ID を指すリンク（sedum-note://attachment/<ID>）にし、戻すときは、どこかのメモに貼ってある添付へ戻す。

import type { NoteRepository } from "../../core/notes/noteRepository";
import { IMAGE_ALIGNMENTS, type ImageAlignment } from "../editor/imageResize";
import { ATTACHMENT_HREF_PREFIX, type BodyExportContext, createMarkdownEscapeReducer, type MarkdownImportContext } from "./markdownDocument";

export function markdownExportContextOf(repository: NoteRepository): BodyExportContext {
  return {
    attachmentHref: ({ id, width, align }) => `${ATTACHMENT_HREF_PREFIX}${id}${layoutQueryOf({ width, align })}`,
    noteTitle: (noteId) => repository.note(noteId)?.content.title ?? null,
    missingNoteTitle: MISSING_NOTE_TITLE,
    escapeReducer: createMarkdownEscapeReducer(),
  };
}

// 知らない ID と、ほかの形のリンクは添付にしない（リンクのまま残る）。
export function markdownImportContextOf(repository: NoteRepository): MarkdownImportContext {
  return {
    noteExists: (noteId) => repository.note(noteId) !== undefined,
    // 書き出したリンクを、そのまま返されたときに失わない。
    keepsLinksToMissingNotes: true,
    attachFile: async (href, label) => {
      if (!href.startsWith(ATTACHMENT_HREF_PREFIX)) {
        return null;
      }
      const [attachmentId = "", query = ""] = href.slice(ATTACHMENT_HREF_PREFIX.length).split("?");
      const attachment = repository.notes().flatMap((note) => note.content.attachments).find((candidate) => candidate.id === attachmentId);
      return attachment
        ? { attachmentId, fileName: label || attachment.fileName, mimeType: attachment.mimeType, byteLength: attachment.byteLength, ...imageLayoutOf(query) }
        : null;
    },
  };
}

// 先のメモが無くなったリンクと埋め込みに書く名前。AI に渡す文なので、ツールの説明と同じ英語にする。
const MISSING_NOTE_TITLE = "missing note";

// 写真の幅（px）と配置を、リンク先の後ろに書いた形（?width=320&align=left）。決めていないものは書かない。
const DEFAULT_IMAGE_ALIGNMENT: ImageAlignment = "center";

function layoutQueryOf({ width, align }: { width: number | null; align: string | null }): string {
  const parameters = new URLSearchParams();
  if (width !== null) {
    parameters.set("width", String(width));
  }
  if (align !== null && align !== DEFAULT_IMAGE_ALIGNMENT) {
    parameters.set("align", align);
  }
  return parameters.size === 0 ? "" : `?${parameters}`;
}

function imageLayoutOf(query: string): { width?: number; align?: string } {
  const parameters = new URLSearchParams(query);
  const width = Math.round(Number(parameters.get("width")));
  const align = parameters.get("align") ?? "";
  return { ...(width > 0 ? { width } : {}), ...(IMAGE_ALIGNMENTS.some((alignment) => alignment === align) ? { align } : {}) };
}
