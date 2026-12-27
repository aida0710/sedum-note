// 2 つの並び（本文のブロック、箇条書きの項目、表の行と列）を比べ、どれがどれを直したものかの組を決める。
// 組にできれば、直したものに、元のものの書式（文字色、列の幅など）を引き継げる。

import { diffBlocks } from "./blockDiff";

// これより似ていないものは、別のものとして扱う（片方を消し、もう片方を足したもの）。
const MIN_PAIR_SIMILARITY = 0.3;
// 似ている度合いを総当たりで比べる組の数の上限。本文を丸ごと書き直したときに、画面が止まらないようにする。
const MAX_COMPARED_PAIRS = 40_000;

export type SequenceAlignmentInput<Item> = {
  oldItems: readonly Item[];
  newItems: readonly Item[];
  // 同じものなら同じ文字になる鍵。
  keyOf: (item: Item) => string;
  // 似ている度合い（0〜1）。組にしてはいけないものは 0。
  similarityOf: (oldItem: Item, newItem: Item) => number;
};

// 新しい並びの番号から、元の並びの番号への対応。順番は入れ替わらない（新しい番号が大きいほど、元の番号も大きい）。
export type SequenceAlignment = Map<number, number>;

export function alignSequences<Item>({ oldItems, newItems, keyOf, similarityOf }: SequenceAlignmentInput<Item>): SequenceAlignment {
  const alignment: SequenceAlignment = new Map();
  let oldIndex = 0;
  let newIndex = 0;
  const pairEqualUntil = (oldEnd: number) => {
    for (; oldIndex < oldEnd; oldIndex += 1, newIndex += 1) {
      alignment.set(newIndex, oldIndex);
    }
  };
  // 同じものどうしを先に組にし、その間に残ったものを、似ている度合いで組にする。
  for (const hunk of diffBlocks(oldItems.map(keyOf), newItems.map(keyOf))) {
    pairEqualUntil(hunk.oldStart);
    const pairs = pairBySimilarity(oldItems.slice(hunk.oldStart, hunk.oldEnd), newItems.slice(hunk.newStart, hunk.newEnd), similarityOf);
    for (const [newOffset, oldOffset] of pairs) {
      alignment.set(hunk.newStart + newOffset, hunk.oldStart + oldOffset);
    }
    oldIndex = hunk.oldEnd;
    newIndex = hunk.newEnd;
  }
  pairEqualUntil(oldItems.length);
  return alignment;
}

// 組にならなかったもののうち、中身がまったく同じものを、位置を動かしたものとして組にする。
export function pairMovedItems<Item>(alignment: SequenceAlignment, { oldItems, newItems, keyOf }: Pick<SequenceAlignmentInput<Item>, "oldItems" | "newItems" | "keyOf">): SequenceAlignment {
  const pairedOldIndexes = new Set(alignment.values());
  const unpairedOldIndexes = new Map<string, number[]>();
  oldItems.forEach((item, index) => {
    if (!pairedOldIndexes.has(index)) {
      const key = keyOf(item);
      unpairedOldIndexes.set(key, [...(unpairedOldIndexes.get(key) ?? []), index]);
    }
  });
  const withMoved = new Map(alignment);
  newItems.forEach((item, index) => {
    const movedFrom = alignment.has(index) ? undefined : unpairedOldIndexes.get(keyOf(item))?.shift();
    if (movedFrom !== undefined) {
      withMoved.set(index, movedFrom);
    }
  });
  return withMoved;
}

// 似ている度合いの合計が一番大きくなるように、順番を変えずに組にする。
function pairBySimilarity<Item>(oldItems: readonly Item[], newItems: readonly Item[], similarityOf: (oldItem: Item, newItem: Item) => number): SequenceAlignment {
  if (oldItems.length === 0 || newItems.length === 0 || oldItems.length * newItems.length > MAX_COMPARED_PAIRS) {
    return new Map();
  }
  const similarities = oldItems.map((oldItem) => newItems.map((newItem) => similarityOf(oldItem, newItem)));
  // best[i][j] は、oldItems[i..] と newItems[j..] を組にしたときの、度合いの合計の最大。
  const best = Array.from({ length: oldItems.length + 1 }, () => new Array<number>(newItems.length + 1).fill(0));
  const pairedTotal = (i: number, j: number) => (similarities[i]![j]! >= MIN_PAIR_SIMILARITY ? similarities[i]![j]! + best[i + 1]![j + 1]! : -1);
  for (let i = oldItems.length - 1; i >= 0; i -= 1) {
    for (let j = newItems.length - 1; j >= 0; j -= 1) {
      best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, pairedTotal(i, j));
    }
  }
  const alignment: SequenceAlignment = new Map();
  let i = 0;
  let j = 0;
  while (i < oldItems.length && j < newItems.length) {
    if (pairedTotal(i, j) === best[i]![j]) {
      alignment.set(j, i);
      i += 1;
      j += 1;
    } else if (best[i + 1]![j] === best[i]![j]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return withRewrittenItems(alignment, similarities);
}

// 組と組の間に、元の側と新しい側が同じ数だけ残っていれば、その場で丸ごと書き直したものとして、前から順に組にする。
function withRewrittenItems(alignment: SequenceAlignment, similarities: number[][]): SequenceAlignment {
  const completed = new Map(alignment);
  const boundaries = [...[...alignment].map(([newIndex, oldIndex]) => ({ newIndex, oldIndex })), { newIndex: similarities[0]?.length ?? 0, oldIndex: similarities.length }];
  let previous = { newIndex: -1, oldIndex: -1 };
  for (const boundary of boundaries) {
    const oldCount = boundary.oldIndex - previous.oldIndex - 1;
    const newCount = boundary.newIndex - previous.newIndex - 1;
    for (let offset = 1; oldCount === newCount && offset <= oldCount; offset += 1) {
      if (similarities[previous.oldIndex + offset]![previous.newIndex + offset]! > 0) {
        completed.set(previous.newIndex + offset, previous.oldIndex + offset);
      }
    }
    previous = boundary;
  }
  return completed;
}

// 2 つの文の似ている度合い（0〜1）。隣り合う 2 字の組が、どれだけ重なるかで測る。
export function textSimilarity(left: string, right: string): number {
  if (left === right) {
    return 1;
  }
  const leftPairs = characterPairCounts(left);
  const rightPairs = characterPairCounts(right);
  let shared = 0;
  let total = 0;
  for (const [pair, count] of leftPairs) {
    shared += Math.min(count, rightPairs.get(pair) ?? 0);
    total += count;
  }
  for (const count of rightPairs.values()) {
    total += count;
  }
  return total === 0 ? 0 : (2 * shared) / total;
}

function characterPairCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (let index = 0; index + 1 < text.length; index += 1) {
    const pair = text.slice(index, index + 2);
    counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }
  return counts;
}
