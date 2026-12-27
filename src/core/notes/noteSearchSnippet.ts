// メモ全体の検索の結果に添える、本文の中の当たった所と、その前後の文。どの言葉で当たったのかを、題だけでなく
// 本文の一部で見せる（noteSearchQuery.ts の言葉で探す）。

import { findFirstFoldedWord } from "./searchTextFolding";

export type SearchSnippet = {
  // 当たった言葉の前の文と後ろの文。本文の途中で切ったときは、切った側に「…」を付ける。
  before: string;
  match: string;
  after: string;
};

// 当たった言葉の前と後ろに出す文字の数。
export type SnippetLength = { before: number; after: number };
// 左の列の 1 行に収まり、前後の文脈が分かる程度にした（後ろを長くする）。
const ONE_LINE: SnippetLength = { before: 12, after: 40 };
const ELLIPSIS = "…";

function singleLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

// words は、文字をそろえた探す言葉（NoteSearchQuery.words）。本文で最初に当たった言葉の所を返す。
// 本文で当たらなければ（題だけで当たった、言葉が無い）null。
export function searchSnippetOf(plainText: string, words: readonly string[], length: SnippetLength = ONE_LINE): SearchSnippet | null {
  const found = findFirstFoldedWord(plainText, words);
  return found === null ? null : snippetAround(plainText, found, length);
}

// 当たった所（found）と、その前後の文。
export function snippetAround(plainText: string, found: { index: number; length: number }, length: SnippetLength): SearchSnippet {
  const start = Math.max(0, found.index - length.before);
  const end = Math.min(plainText.length, found.index + found.length + length.after);
  return {
    before: (start > 0 ? ELLIPSIS : "") + singleLine(plainText.slice(start, found.index)).trimStart(),
    match: plainText.slice(found.index, found.index + found.length),
    after: singleLine(plainText.slice(found.index + found.length, end)).trimEnd() + (end < plainText.length ? ELLIPSIS : ""),
  };
}
