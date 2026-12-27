// 本文を直したときに、無くなったもの（添付、Markdown に無い書式、リンクの先になるブロックの ID）を調べる。
// AI には見えないものが消えたことを、ツールの結果で知らせるのに使う。

import type { JSONContent } from "@tiptap/core";
import { BLOCK_ID_ATTRIBUTE, isBlockId } from "../../core/notes/bodyBlocks";
import { ATTACHMENT_FILE_NODE, ATTACHMENT_IMAGE_NODE } from "../../core/notes/bodyText";
import { COLUMNS_NODE } from "../editor/columnsNode";

// Markdown に無い書式の種類。
type UnwrittenFormat = "textColor" | "highlightColor" | "cellBackground" | "mergedCells" | "columnWidths" | "columnLayout" | "imageLayout" | "foldedBlocks";

export type BodyLosses = {
  removedAttachments: Array<{ attachmentId: string; fileName: string }>;
  // 書式ごとの、付いている所の数。直す前より減ったものだけを挙げる。
  lostFormatting: Array<{ format: UnwrittenFormat; before: number; after: number }>;
  removedBlockIds: string[];
};

function* nodesIn(node: JSONContent): Generator<JSONContent> {
  yield node;
  for (const child of node.content ?? []) {
    yield* nodesIn(child);
  }
}

function formatsOf(node: JSONContent): UnwrittenFormat[] {
  const { attrs = {}, marks = [], type } = node;
  const formats: Array<[UnwrittenFormat, boolean]> = [
    ["textColor", marks.some((mark) => mark.type === "textColor")],
    ["highlightColor", marks.some((mark) => mark.type === "highlight" && (mark.attrs?.color ?? "yellow") !== "yellow")],
    ["cellBackground", Boolean(attrs.backgroundColor)],
    ["mergedCells", Number(attrs.colspan ?? 1) * Number(attrs.rowspan ?? 1) > 1],
    ["columnWidths", Boolean(attrs.colwidth)],
    ["columnLayout", type === COLUMNS_NODE],
    ["imageLayout", type === ATTACHMENT_IMAGE_NODE && (Boolean(attrs.width) || (attrs.align ?? "center") !== "center")],
    ["foldedBlocks", attrs.collapsed === true],
  ];
  return formats.flatMap(([format, isUsed]) => (isUsed ? [format] : []));
}

function formatCounts(document: JSONContent): Map<UnwrittenFormat, number> {
  const counts = new Map<UnwrittenFormat, number>();
  for (const node of nodesIn(document)) {
    for (const format of formatsOf(node)) {
      // 文字の書式は、同じ書式の続きが分かれても増えて見えないよう、文字の数で数える。
      counts.set(format, (counts.get(format) ?? 0) + (node.text?.length ?? 1));
    }
  }
  return counts;
}

function attachmentsIn(document: JSONContent): Map<string, string> {
  const attachments = [...nodesIn(document)].filter(({ type }) => type === ATTACHMENT_IMAGE_NODE || type === ATTACHMENT_FILE_NODE);
  return new Map(attachments.map(({ attrs }) => [String(attrs?.attachmentId), String(attrs?.fileName ?? "")]));
}

const blockIdsIn = (document: JSONContent): string[] => [...nodesIn(document)].map(({ attrs }) => attrs?.[BLOCK_ID_ATTRIBUTE] as unknown).filter(isBlockId);

export function bodyLossesBetween(before: JSONContent, after: JSONContent): BodyLosses {
  const [remainingAttachments, remainingBlockIds, countsAfter] = [attachmentsIn(after), new Set(blockIdsIn(after)), formatCounts(after)];
  return {
    removedAttachments: [...attachmentsIn(before)].filter(([attachmentId]) => !remainingAttachments.has(attachmentId)).map(([attachmentId, fileName]) => ({ attachmentId, fileName })),
    lostFormatting: [...formatCounts(before)].map(([format, count]) => ({ format, before: count, after: countsAfter.get(format) ?? 0 })).filter((loss) => loss.after < loss.before),
    removedBlockIds: blockIdsIn(before).filter((blockId) => !remainingBlockIds.has(blockId)),
  };
}
