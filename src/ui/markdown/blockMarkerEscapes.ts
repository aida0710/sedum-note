// 段落の行の先頭にある、Markdown ではブロックの印になる字（「- 」「# 」「1. 」など）をエスケープする。
// Tiptap の書き出しは、書式の印（*、_ など）しかエスケープしないので、「1. 」で始まる段落が、読み直すと番号付きの箇条書きになる。

import type { JSONContent } from "@tiptap/core";

// 箇条書き・見出し・番号付きの箇条書きの印と、行の全体が - か = だけのもの（区切り線と、前の行を見出しにする印）。
// 「*」「_」「~」「`」「>」は、Tiptap がエスケープする。
const BLOCK_MARKER = /^ {0,3}(?:\d{1,9}[.)](?=\s|$)|[-+](?=\s|$)|#(?=#{0,5}(?:\s|$))|-(?=-+\s*$)|=(?==*\s*$))/;

export function escapeBlockMarkers(markdown: string, node: JSONContent, parentNode: JSONContent | undefined): string {
  if (parentNode?.type !== "paragraph") {
    return markdown;
  }
  const siblings = parentNode.content ?? [];
  const index = siblings.indexOf(node);
  const startsLine = index === 0 || siblings[index - 1]?.type === "hardBreak";
  return startsLine ? markdown.replace(BLOCK_MARKER, (marker) => `${marker.slice(0, -1)}\\${marker.slice(-1)}`) : markdown;
}
