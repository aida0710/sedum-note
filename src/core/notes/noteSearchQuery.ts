// メモ全体の検索の言葉の読み方。空白で区切った言葉（題か本文にすべて含むメモ）のほかに、絞り込みの書き方がある。
//   #タグ、tag:タグ: そのタグのメモ
//   notebook:名前、ノートブック:名前: 名前にその文字を含むノートブック（その中の入れ子のノートブックを含む）に入っているメモ
//   "空白を含む 言葉": 引用符で囲むと、空白ごと 1 つの言葉として探す（notebook:"旅行 計画" のようにも使える）
// 全角と半角、大文字と小文字は区別しない（searchTextFolding.ts）。

import { foldForSearch } from "./searchTextFolding";

export type NoteSearchQuery = {
  // 文字をそろえた（foldForSearch）、題か本文に含むべき言葉。
  words: string[];
  // 文字をそろえた、タグの名前（# を除く）。
  tags: string[];
  // 文字をそろえた、ノートブックの名前に含むべき文字。
  notebookNames: string[];
};

// 打った言葉と同じくそろえておく（全角の「＃」「：」や、カタカナの「ノートブック:」もそのまま読めるように）。
const TAG_PREFIXES = ["#", "tag:"].map((prefix) => foldForSearch(prefix));
const NOTEBOOK_PREFIXES = ["notebook:", "ノートブック:"].map((prefix) => foldForSearch(prefix));

// 空白で区切る。引用符で囲んだ所は空白を含めて 1 つにする（引用符は外す）。
function tokensOf(text: string): string[] {
  return [...text.matchAll(/(?:[^\s"]+|"[^"]*")+/g)].map((match) => match[0].replaceAll('"', "")).filter((token) => token !== "");
}

function withoutPrefix(token: string, prefixes: string[]): string | null {
  const prefix = prefixes.find((candidate) => token.startsWith(candidate));
  return prefix === undefined ? null : token.slice(prefix.length);
}

export function parseNoteSearchQuery(text: string): NoteSearchQuery {
  const query: NoteSearchQuery = { words: [], tags: [], notebookNames: [] };
  for (const token of tokensOf(text)) {
    // 先にそろえるので、全角の「＃」「：」で書いた絞り込みも読める。
    const folded = foldForSearch(token);
    const tag = withoutPrefix(folded, TAG_PREFIXES);
    const notebookName = withoutPrefix(folded, NOTEBOOK_PREFIXES);
    if (tag) {
      query.tags.push(tag);
    } else if (notebookName) {
      query.notebookNames.push(notebookName);
    } else {
      query.words.push(folded);
    }
  }
  return query;
}

// タグの名前だけを別に受け取るとき（# は付いていてもいなくてもよい）の、比べる形。
export function foldedTagName(tag: string): string {
  const folded = foldForSearch(tag.trim());
  return withoutPrefix(folded, TAG_PREFIXES) ?? folded;
}

// 検索で当たらなかったときに、検索した言葉から作るメモの題。絞り込み（#タグ・notebook:）は題に入れず、言葉だけを打ったままの形で並べる。
// 言葉が無ければ（絞り込みだけの検索）、空の文字。
export function noteTitleFromSearchText(text: string): string {
  return tokensOf(text).filter((token) => {
    const folded = foldForSearch(token);
    return withoutPrefix(folded, TAG_PREFIXES) === null && withoutPrefix(folded, NOTEBOOK_PREFIXES) === null;
  }).join(" ");
}

export type SearchableNote = {
  title: string;
  plainText: string;
  tags: string[];
  // メモを入れたノートブック。null なら「未指定」。
  notebookId: string | null;
};

// notebookNamesOf は、ノートブックの ID から、そのノートブックと親のノートブックの名前を引く。
// 題と本文をそろえた形は、同じ SearchableNote なら覚えておく（検索している間は、保存のたびに全部のメモを比べ直すため）。
const foldedTextOfNote = new WeakMap<SearchableNote, string>();

function foldedTextOf(note: SearchableNote): string {
  let folded = foldedTextOfNote.get(note);
  if (folded === undefined) {
    folded = foldForSearch(`${note.title}\n${note.plainText}`);
    foldedTextOfNote.set(note, folded);
  }
  return folded;
}

// 言葉・タグ・ノートブックのうち、検索に入っていないものは、そろえる手間をかけずに通す（検索していないときも、
// 左の列の一覧を作るたびにここを通るので、長いメモの本文を毎回そろえると重い）。
export function matchesNoteSearch(note: SearchableNote, query: NoteSearchQuery, notebookNamesOf: (notebookId: string) => string[]): boolean {
  if (query.words.length > 0) {
    const haystack = foldedTextOf(note);
    if (!query.words.every((word) => haystack.includes(word))) {
      return false;
    }
  }
  if (query.tags.length > 0) {
    const tags = note.tags.map(foldForSearch);
    if (!query.tags.every((tag) => tags.includes(tag))) {
      return false;
    }
  }
  if (query.notebookNames.length === 0) {
    return true;
  }
  const notebookNames = note.notebookId === null ? [] : notebookNamesOf(note.notebookId).map(foldForSearch);
  return query.notebookNames.every((name) => notebookNames.some((notebookName) => notebookName.includes(name)));
}
