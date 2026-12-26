// 探すときに、見た目が同じ文字の書き方の違いをそろえる。
// 全角と半角（「ＡＢＣ」と「ABC」、「１２３」と「123」、「ﾒﾓ」と「メモ」）、大文字と小文字、ひらがなとカタカナ（「めも」と「メモ」）を、
// 同じ文字として比べる。

// keepsCase は、大文字と小文字を区別して探すとき（メモの中の検索の切り替え）に true にする。全角と半角だけをそろえる。
export type FoldOptions = { keepsCase?: boolean };

// カタカナの「ァ」〜「ヶ」と、くり返しの「ヽ」「ヾ」。ひらがなの同じ字との差は、どれも 0x60。
// 「ヷ」〜「ヺ」は 1 文字のひらがなが無いので、そのままにする。
const KATAKANA_WITH_HIRAGANA = /[\u30A1-\u30F6\u30FD\u30FE]/g;
const KATAKANA_TO_HIRAGANA_OFFSET = 0x60;

// 1 文字を 1 文字にするので、文字の位置は変わらない。
function katakanaToHiragana(text: string): string {
  return text.replace(KATAKANA_WITH_HIRAGANA, (katakana) => String.fromCharCode(katakana.charCodeAt(0) - KATAKANA_TO_HIRAGANA_OFFSET));
}

function foldCharacters(text: string, { keepsCase = false }: FoldOptions): string {
  const widthFolded = katakanaToHiragana(text.normalize("NFKC"));
  return keepsCase ? widthFolded : widthFolded.toLocaleLowerCase();
}

// 当たるかどうかだけを見るとき（位置が要らないとき）に使う。
export function foldForSearch(text: string): string {
  return foldCharacters(text, {});
}

// そろえた文字列と、その各文字が元の文字列のどこから来たか。
// そろえると文字の数が変わる（「ｶﾞ」は 2 文字から「ガ」1 文字に、「㍍」は 1 文字から「メートル」4 文字になる）ので、
// 当たった所を元の文字列の位置へ戻すのに使う。
export type FoldedText = {
  text: string;
  // そろえた文字列の i 文字目の元になった、元の文字列のまとまりの始まりと終わり。
  originalStarts: number[];
  originalEnds: number[];
};

// 1 つにまとまる文字の並び（元の文字と、それに付く濁点・半濁点・結合文字）。まとまりごとにそろえると、
// 文字列全体をそろえたのと同じ結果になり、まとまりの位置も分かる。
const CHARACTER_WITH_MARKS = /[\s\S][\p{M}ﾞﾟ]*/gu;

// まとまりごとに、そろえた文字と、元の文字列での位置を返す。
function* foldedClusters(text: string, options: FoldOptions): Generator<{ foldedCluster: string; start: number; end: number }> {
  for (const match of text.matchAll(CHARACTER_WITH_MARKS)) {
    yield { foldedCluster: foldCharacters(match[0], options), start: match.index, end: match.index + match[0].length };
  }
}

export function foldWithPositions(text: string, options: FoldOptions = {}): FoldedText {
  const folded: FoldedText = { text: "", originalStarts: [], originalEnds: [] };
  for (const { foldedCluster, start, end } of foldedClusters(text, options)) {
    folded.text += foldedCluster;
    for (let index = 0; index < foldedCluster.length; index += 1) {
      folded.originalStarts.push(start);
      folded.originalEnds.push(end);
    }
  }
  return folded;
}

export type TextRange = { index: number; length: number };

// そろえた文字列の中の範囲を、元の文字列の範囲にする。範囲が空なら null。
export function originalRangeOf(folded: FoldedText, foldedRange: TextRange): TextRange | null {
  const start = folded.originalStarts[foldedRange.index];
  const end = folded.originalEnds[foldedRange.index + foldedRange.length - 1];
  if (foldedRange.length <= 0 || start === undefined || end === undefined) {
    return null;
  }
  return { index: start, length: end - start };
}

// text の中で、そろえた言葉（foldForSearch を通したもの）のどれかが最初に当たる所を、元の文字列の範囲で返す。当たらなければ null。
// 位置を付けてそろえるのは、文字列全体をまとめてそろえるより何十倍も遅い。先にまとめてそろえて当たった所を見つけ、
// 位置は、そこまでの文字でだけ数える（検索では、1 文字打つたびに、結果のメモの数だけ呼ばれる）。
export function findFirstFoldedWord(text: string, foldedWords: readonly string[]): TextRange | null {
  const foldedText = foldForSearch(text);
  let first: TextRange | null = null;
  for (const word of foldedWords) {
    const index = word === "" ? -1 : foldedText.indexOf(word);
    if (index !== -1 && (first === null || index < first.index)) {
      first = { index, length: word.length };
    }
  }
  return first === null ? null : originalRangeIn(text, first);
}

// foldForSearch(text) の中の範囲を、text の範囲にする。
function originalRangeIn(text: string, foldedRange: TextRange): TextRange | null {
  const foldedEnd = foldedRange.index + foldedRange.length;
  let foldedLength = 0;
  let originalStart: number | null = null;
  for (const { foldedCluster, start, end } of foldedClusters(text, {})) {
    foldedLength += foldedCluster.length;
    if (originalStart === null && foldedLength > foldedRange.index) {
      originalStart = start;
    }
    if (originalStart !== null && foldedLength >= foldedEnd) {
      return { index: originalStart, length: end - originalStart };
    }
  }
  return null;
}
