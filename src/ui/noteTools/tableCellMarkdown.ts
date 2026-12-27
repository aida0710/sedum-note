// 表のセルの中身と Markdown の変換。セルの Markdown は、Markdown の表の 1 マスと同じく、1 行の文（改行は <br>）として読む。
// 「1. 」や「- 」で始まるセルを、箇条書きにはしない。

import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type BodyExportContext, documentToMarkdown, type MarkdownImportContext, type MarkdownImportProblem } from "../markdown/markdownDocument";
import { mergeCellContent } from "./bodyMerge";
import { blockReaderOf, readMarkdown } from "./noteBodyChange";

type MarkdownContexts = { exportContext: BodyExportContext; importContext: MarkdownImportContext };

// 表の 1 マスに書ける形にする（区切りの | をエスケープし、改行を <br> にする）。もうエスケープしてある | は、そのまま。
const asTableSquare = (markdown: string): string => markdown.trim().replace(/\\[\s\S]|\|/g, (part) => (part === "|" ? "\\|" : part)).replace(/\r?\n/g, "<br>");

export const cellMarkdownOf = (cell: ProseMirrorNode, exportContext: BodyExportContext): string =>
  documentToMarkdown({ type: "doc", content: (cell.toJSON() as JSONContent).content ?? [] }, exportContext).trim();

// Markdown を 1 つずつ、セルの中身のブロックにする。
export async function cellContentsFromMarkdown(markdowns: string[], importContext: MarkdownImportContext): Promise<{ contents: JSONContent[][]; problems: MarkdownImportProblem[] }> {
  // 1 列の表にして 1 回で読む。
  const { blocks, problems } = await readMarkdown(["|   |", "| --- |", ...markdowns.map((markdown) => `| ${asTableSquare(markdown)} |`)].join("\n"), importContext, "drop");
  const [, ...rows] = blocks[0]?.content ?? [];
  return { contents: markdowns.map((_, index) => rows[index]?.content?.[0]?.content ?? [{ type: "paragraph" }]), problems };
}

// 今のセルを、渡された Markdown のとおりに直す。変えていない文字の、文字色などの書式は残す。
export async function rewrittenCellContents(cells: Array<{ cell: ProseMirrorNode; markdown: string }>, { exportContext, importContext }: MarkdownContexts): Promise<{ contents: JSONContent[][]; problems: MarkdownImportProblem[] }> {
  const { contents: theirs, problems } = await cellContentsFromMarkdown(cells.map(({ markdown }) => markdown), importContext);
  const { contents: base } = await cellContentsFromMarkdown(cells.map(({ cell }) => cellMarkdownOf(cell, exportContext)), importContext);
  const reader = blockReaderOf(exportContext, importContext);
  const contents = await Promise.all(cells.map(async ({ cell }, index) =>
    (await mergeCellContent({ ours: cell.toJSON() as JSONContent, base: { content: base[index] }, theirs: { content: theirs[index] } }, reader)) ?? theirs[index]!));
  return { contents, problems };
}
