// 本文の中の文字を探して置き換える。リンク先・添付・メモへのリンクの名前など、文字でないものには触らない。
// 太字などの書式の境目をまたぐ文字も当たり、置き換えた文字には、当たりの初めの文字の書式が付く。

import type { JSONContent } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { documentSchema } from "../editor/documentSchema";
import { escapeRegex, findSearchMatches, type SearchOptions } from "../editor/searchMatches";
import { replaceMatches } from "../editor/searchReplacement";

// 言葉での検索は、全角と半角をそろえ、空白で区切って探す。書いたとおりに探すには、文字をそのまま表す正規表現を渡す。
const LITERAL_SEARCH: SearchOptions = { regex: true, caseSensitive: true, wholeWord: false };

export type TextReplacement = { oldText: string; newText: string };
export type ReplacedDocument = { document: JSONContent; replacementCount: number };

// pattern は正規表現の元の文字。newText は、そのままの字として入れる。
export function replacePatternInDocument(document: JSONContent, { pattern, newText }: { pattern: string; newText: string }): ReplacedDocument {
  const doc = documentSchema().nodeFromJSON(document);
  const { matches } = findSearchMatches(doc, pattern, LITERAL_SEARCH);
  if (matches.length === 0) {
    return { document, replacementCount: 0 };
  }
  // 正規表現の置換では $ が特別な字なので、$$ と書いて、そのままの字にする。
  const replaced = replaceMatches(EditorState.create({ doc }).tr, matches, newText.replaceAll("$", "$$$$"));
  return { document: replaced.doc.toJSON() as JSONContent, replacementCount: matches.length };
}

// 書いてあるとおりに探す。
export const replaceTextInDocument = (document: JSONContent, { oldText, newText }: TextReplacement): ReplacedDocument =>
  replacePatternInDocument(document, { pattern: escapeRegex(oldText), newText });
