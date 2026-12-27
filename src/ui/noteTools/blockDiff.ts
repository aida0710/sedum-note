// 文字の並び（ブロックごとの Markdown、行、単語）を 2 つ比べ、変わった所をまとめる。

// 前の並びの [oldStart, oldEnd) を、後ろの並びの [newStart, newEnd) に入れ替える 1 か所。
export type BlockHunk = { oldStart: number; oldEnd: number; newStart: number; newEnd: number };

// 総当たりで比べる組の数の上限。本文を丸ごと書き直した長いメモで、画面が止まらないようにする。超えたら、間を全部入れ替える。
const MAX_COMPARED_PAIRS = 4_000_000;

// 最長共通部分列で、同じまま残るブロックを決め、その間を入れ替える所にする。前から順に並べて返す。
export function diffBlocks(oldBlocks: readonly string[], newBlocks: readonly string[]): BlockHunk[] {
  // 両端の同じ所は、総当たりで比べるまでもなく残る。
  const shorterLength = Math.min(oldBlocks.length, newBlocks.length);
  let start = 0;
  while (start < shorterLength && oldBlocks[start] === newBlocks[start]) {
    start += 1;
  }
  let endLength = 0;
  while (endLength < shorterLength - start && oldBlocks[oldBlocks.length - 1 - endLength] === newBlocks[newBlocks.length - 1 - endLength]) {
    endLength += 1;
  }
  const oldMiddle = oldBlocks.slice(start, oldBlocks.length - endLength);
  const newMiddle = newBlocks.slice(start, newBlocks.length - endLength);
  const hunks = oldMiddle.length * newMiddle.length > MAX_COMPARED_PAIRS
    ? [{ oldStart: 0, oldEnd: oldMiddle.length, newStart: 0, newEnd: newMiddle.length }]
    : diffByLongestCommonSubsequence(oldMiddle, newMiddle);
  return hunks.map((hunk) => ({ oldStart: hunk.oldStart + start, oldEnd: hunk.oldEnd + start, newStart: hunk.newStart + start, newEnd: hunk.newEnd + start }));
}

function diffByLongestCommonSubsequence(oldBlocks: readonly string[], newBlocks: readonly string[]): BlockHunk[] {
  // common[i][j] は、oldBlocks[i..] と newBlocks[j..] の共通部分列の長さ。
  const common = Array.from({ length: oldBlocks.length + 1 }, () => new Array<number>(newBlocks.length + 1).fill(0));
  for (let i = oldBlocks.length - 1; i >= 0; i -= 1) {
    for (let j = newBlocks.length - 1; j >= 0; j -= 1) {
      common[i]![j] = oldBlocks[i] === newBlocks[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const hunks: BlockHunk[] = [];
  let open: BlockHunk | null = null;
  let i = 0;
  let j = 0;
  while (i < oldBlocks.length || j < newBlocks.length) {
    if (i < oldBlocks.length && j < newBlocks.length && oldBlocks[i] === newBlocks[j]) {
      if (open) {
        hunks.push(open);
        open = null;
      }
      i += 1;
      j += 1;
      continue;
    }
    open ??= { oldStart: i, oldEnd: i, newStart: j, newEnd: j };
    // 足す方と消す方のうち、残せる共通部分が長くなる方へ進む。
    if (j < newBlocks.length && (i === oldBlocks.length || common[i]![j + 1]! >= common[i + 1]![j]!)) {
      j += 1;
      open.newEnd = j;
    } else {
      i += 1;
      open.oldEnd = i;
    }
  }
  if (open) {
    hunks.push(open);
  }
  return hunks;
}
