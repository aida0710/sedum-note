// 検索の当たりを、別の文字に置き換える（メモの中の検索の置換と、AI のツールの一括置換）。

import type { Transaction } from "@tiptap/pm/state";
import type { SearchMatch } from "./searchMatches";

// 空の文字に置き換えるときは、当たりを消す（insertText は空の文字を入れられない）。正規表現の $1 などは、当たりごとに展開する。
export function replaceMatch(transaction: Transaction, match: SearchMatch, replacement: string): Transaction {
  const text = match.replacementFor(replacement);
  return text === "" ? transaction.delete(match.from, match.to) : transaction.insertText(text, match.from, match.to);
}

// 後ろから置き換えるので、前の当たりの位置は変わらない。
export function replaceMatches(transaction: Transaction, matches: readonly SearchMatch[], replacement: string): Transaction {
  [...matches].reverse().forEach((match) => replaceMatch(transaction, match, replacement));
  return transaction;
}
