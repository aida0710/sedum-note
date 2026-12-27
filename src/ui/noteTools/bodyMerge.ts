// 本文の 3 方向の突き合わせ（ours・base・theirs の意味は attributeMerge.ts）。AI が渡した Markdown のとおりに本文を直しながら、
// Markdown に無いもの（文字色、列の幅、段組み、折りたたみなど）を、直していない所に残す。
//
// 段組みは Markdown では段ごとのブロックに分かれるので、段の中のブロックも一番上のブロックと同じ 1 つの並びにして比べ、
// 直したあとで元の段へ戻す。

import type { JSONContent } from "@tiptap/core";
import { ATTACHMENT_FILE_NODE, ATTACHMENT_IMAGE_NODE } from "../../core/notes/bodyText";
import { BLOCK_ID_ATTRIBUTE } from "../../core/notes/bodyBlocks";
import { CALLOUT_NODE } from "../editor/calloutNode";
import { COLUMN_NODE, COLUMNS_NODE } from "../editor/columnsNode";
import { mergeAttributes, type ThreeWay } from "./attributeMerge";
import { comparableJson, comparableText, isSameJson, TEXT_BLOCK_NODES } from "./documentJson";
import { diffBlocks } from "./blockDiff";
import { mergeInlineContent } from "./inlineMerge";
import { alignSequences, pairMovedItems, textSimilarity } from "./sequenceAlignment";
import { mergeTable } from "./tableMerge";

export type BlockReader = {
  // ブロック 1 つの Markdown。書き出すものが無ければ null。
  markdownOf: (block: JSONContent) => string | null;
  // ブロック 1 つを、Markdown にして読み直したもの。
  readBack: (block: JSONContent) => Promise<JSONContent[]>;
};

export type MergedBlocks = {
  blocks: JSONContent[];
  // 比べたブロックごとの Markdown。差分を見せるのに使う。
  oldMarkdowns: string[];
  newMarkdowns: string[];
};

// 段組みの中の、どの段か。
type ColumnPlace = { columnsIndex: number; columnIndex: number };
type Slot = { block: JSONContent; place: ColumnPlace | null };

const LIST_NODES: readonly string[] = ["bulletList", "orderedList", "taskList"];
const LIST_ITEM_NODES: readonly string[] = ["listItem", "taskItem"];
const QUOTE_NODES: readonly string[] = ["blockquote", CALLOUT_NODE];
const ATTACHMENT_NODES: readonly string[] = [ATTACHMENT_IMAGE_NODE, ATTACHMENT_FILE_NODE];
// 種類を変えても、同じものを直したと見てよいブロックの組。段落を見出しにしても、文字色は残せる。
const CONVERTIBLE_NODES: readonly (readonly string[])[] = [["paragraph", "heading"], LIST_NODES, LIST_ITEM_NODES, QUOTE_NODES];
// 少しも似ていない文に書き換えたブロックも、前後の並びから同じものだと分かれば組にする。
const MIN_BLOCK_SIMILARITY = 0.01;

const isConvertible = (left: JSONContent, right: JSONContent): boolean =>
  left.type === right.type || CONVERTIBLE_NODES.some((types) => types.includes(left.type ?? "") && types.includes(right.type ?? ""));

function blockSimilarity(left: JSONContent, right: JSONContent): number {
  if (!isConvertible(left, right)) {
    return 0;
  }
  if (ATTACHMENT_NODES.includes(left.type ?? "")) {
    return left.attrs?.attachmentId === right.attrs?.attachmentId ? 1 : 0;
  }
  const blockId: unknown = left.attrs?.[BLOCK_ID_ATTRIBUTE];
  if (typeof blockId === "string" && blockId === right.attrs?.[BLOCK_ID_ATTRIBUTE]) {
    return 1;
  }
  return Math.max(textSimilarity(comparableText(left), comparableText(right)), MIN_BLOCK_SIMILARITY);
}

const slotsOf = (blocks: JSONContent[]): Slot[] => blocks.flatMap((block, columnsIndex): Slot[] => (block.type === COLUMNS_NODE
  ? (block.content ?? []).flatMap((column, columnIndex) => (column.content ?? []).map((inner) => ({ block: inner, place: { columnsIndex, columnIndex } })))
  : [{ block, place: null }]));

const isEmptyParagraph = (block: JSONContent): boolean => block.type === "paragraph" && (block.content ?? []).length === 0;

// 今の本文のブロックと、それを読み直したものの組。たいていは 1 つずつだが、読み直すと分かれるもの、隣とつながるもの（続けて並んだ
// 箇条書き）、消えるもの（段の中の空の段落、先のメモが消えた埋め込み）がある。
type BlockGroup = { slotIndexes: number[]; base: JSONContent[] };
// 比べるブロック。groupIndex は、base のどの組のものか（新しい本文のブロックでは使わない）。
type ComparedBlock = { block: JSONContent; markdown: string; groupIndex: number };
type PlacedBlock = Slot & { slotIndex: number | null };

// ours は今の本文の（または、囲んでいるブロックの中の）ブロックの並び、base はその全体を Markdown にして読み直したもの、theirs は AI が
// 渡した Markdown を読んだもの。
export async function mergeBlocks({ ours, base, theirs }: ThreeWay<JSONContent[]>, reader: BlockReader): Promise<MergedBlocks> {
  const slots = slotsOf(ours);
  const groups = await groupsOf(slots, base, reader);
  const oldBlocks = groups.flatMap((group, groupIndex) => group.base.map((block): ComparedBlock => ({ block, markdown: reader.markdownOf(block) ?? "", groupIndex })));
  const newBlocks = theirs.map((block): ComparedBlock => ({ block, markdown: reader.markdownOf(block) ?? "", groupIndex: -1 }));
  const input = {
    oldItems: oldBlocks, newItems: newBlocks,
    keyOf: ({ markdown }: ComparedBlock) => markdown,
    similarityOf: (left: ComparedBlock, right: ComparedBlock) => blockSimilarity(left.block, right.block),
  };
  const inOrder = alignSequences(input);
  const alignment = pairMovedItems(inOrder, input);

  // 組のブロックの全部が、変わらずに続いて返ってきたか。
  const isWholeGroupReturned = (newIndex: number, oldIndex: number, { base: parts }: BlockGroup): boolean =>
    oldBlocks[oldIndex - 1]?.groupIndex !== oldBlocks[oldIndex]!.groupIndex
    && parts.every((_, offset) => alignment.get(newIndex + offset) === oldIndex + offset && newBlocks[newIndex + offset]?.markdown === oldBlocks[oldIndex + offset]?.markdown);

  const placed: PlacedBlock[] = [];
  let newIndex = 0;
  while (newIndex < newBlocks.length) {
    const { block: theirBlock, markdown } = newBlocks[newIndex]!;
    const oldIndex = alignment.get(newIndex);
    const oldBlock = oldIndex === undefined ? undefined : oldBlocks[oldIndex];
    if (oldIndex === undefined || oldBlock === undefined) {
      placed.push({ block: theirBlock, place: null, slotIndex: null });
      newIndex += 1;
      continue;
    }
    const group = groups[oldBlock.groupIndex]!;
    const [slotIndex, ...otherSlotIndexes] = group.slotIndexes;
    // 動かしたブロックは、元の段には戻さない。
    const originOf = (index: number) => (inOrder.has(newIndex) ? { place: slots[index]!.place, slotIndex: index } : { place: null, slotIndex: null });
    if (isWholeGroupReturned(newIndex, oldIndex, group)) {
      placed.push(...group.slotIndexes.map((index) => ({ block: slots[index]!.block, ...originOf(index) })));
      newIndex += group.base.length;
      continue;
    }
    // 直したブロックは、今の本文のブロックと 1 つずつの組になっているときだけ、書式を引き継げる。
    const isOneToOne = slotIndex !== undefined && otherSlotIndexes.length === 0 && group.base.length === 1;
    const block = !isOneToOne || oldBlock.markdown === markdown ? theirBlock : await mergeBlock({ ours: slots[slotIndex]!.block, base: oldBlock.block, theirs: theirBlock }, reader);
    placed.push({ block, ...(slotIndex === undefined ? { place: null, slotIndex: null } : originOf(slotIndex)) });
    newIndex += 1;
  }
  const unwrittenSlotIndexes = groups.filter((group) => group.base.length === 0).flatMap((group) => group.slotIndexes);
  return {
    blocks: blocksInColumns(withUnwrittenBlocks(placed, slots, unwrittenSlotIndexes), ours),
    oldMarkdowns: oldBlocks.map(({ markdown }) => markdown),
    newMarkdowns: newBlocks.map(({ markdown }) => markdown),
  };
}

// 今の本文のブロックを 1 つずつ読み直したものと、全体を読み直したもの（base）とを比べ、base のどれがどのブロックのものかを決める。
async function groupsOf(slots: Slot[], base: JSONContent[], reader: BlockReader): Promise<BlockGroup[]> {
  const parts = (await Promise.all(slots.map(async ({ block }, slotIndex) => {
    const markdown = reader.markdownOf(block);
    // 空の段落は、1 つだけで読み直すと消える。
    const readBack = markdown === null ? [] : markdown === "" ? [block] : await reader.readBack(block);
    return readBack.map((part) => ({ slotIndex, markdown: reader.markdownOf(part) ?? "" }));
  }))).flat();
  const hunks = diffBlocks(parts.map(({ markdown }) => markdown), base.map((block) => reader.markdownOf(block) ?? ""));
  const groups: BlockGroup[] = [];
  const addPart = (slotIndex: number, blocks: JSONContent[]) => {
    const last = groups[groups.length - 1];
    if (last?.slotIndexes.includes(slotIndex)) {
      last.base.push(...blocks);
    } else {
      groups.push({ slotIndexes: [slotIndex], base: [...blocks] });
    }
  };
  let [partIndex, baseIndex] = [0, 0];
  const addSamePartsUntil = (partEnd: number) => {
    for (; partIndex < partEnd; partIndex += 1, baseIndex += 1) {
      addPart(parts[partIndex]!.slotIndex, [base[baseIndex]!]);
    }
  };
  for (const hunk of hunks) {
    addSamePartsUntil(hunk.oldStart);
    const slotIndexes = [...new Set(parts.slice(hunk.oldStart, hunk.oldEnd).map(({ slotIndex }) => slotIndex))];
    const blocks = base.slice(hunk.newStart, hunk.newEnd);
    if (slotIndexes.length === blocks.length) {
      slotIndexes.forEach((slotIndex, offset) => addPart(slotIndex, [blocks[offset]!]));
    } else if (blocks.length === 0) {
      slotIndexes.forEach((slotIndex) => addPart(slotIndex, []));
    } else {
      groups.push({ slotIndexes, base: blocks });
    }
    [partIndex, baseIndex] = [hunk.oldEnd, hunk.newEnd];
  }
  addSamePartsUntil(parts.length);
  const writtenSlotIndexes = new Set(groups.flatMap(({ slotIndexes }) => slotIndexes));
  const unwritten = slots.flatMap((_, slotIndex) => (writtenSlotIndexes.has(slotIndex) ? [] : [{ slotIndexes: [slotIndex], base: [] }]));
  return [...groups, ...unwritten];
}

// Markdown に出てこないブロックは、AI には見えていないので消さない。元の並びで 1 つ前にあったブロックのすぐ後ろに残す。
function withUnwrittenBlocks(placed: PlacedBlock[], slots: Slot[], unwrittenSlotIndexes: number[]): Slot[] {
  const completed = [...placed];
  for (const slotIndex of [...unwrittenSlotIndexes].sort((left, right) => left - right)) {
    const previousPosition = completed.findLastIndex((candidate) => candidate.slotIndex !== null && candidate.slotIndex < slotIndex);
    completed.splice(previousPosition + 1, 0, { ...slots[slotIndex]!, slotIndex });
  }
  return completed;
}

// 段の中にあったブロックを、段組みへ戻す。足したブロックは、同じ段組みのブロックに挟まれていれば、前のブロックと同じ段に入れる。
function blocksInColumns(slots: Slot[], ours: JSONContent[]): JSONContent[] {
  const placeOf = (index: number): ColumnPlace | null => {
    const own = slots[index]!.place;
    if (own) {
      return own;
    }
    const previous = slots.slice(0, index).findLast(({ place }) => place !== null)?.place;
    const next = slots.slice(index + 1).find(({ place }) => place !== null)?.place;
    return previous && next && previous.columnsIndex === next.columnsIndex ? previous : null;
  };
  const blocks: JSONContent[] = [];
  const openColumns = new Map<number, JSONContent[][]>();
  slots.forEach(({ block }, index) => {
    const place = placeOf(index);
    if (!place) {
      blocks.push(block);
      return;
    }
    let columnContents = openColumns.get(place.columnsIndex);
    if (!columnContents) {
      columnContents = (ours[place.columnsIndex]?.content ?? []).map(() => []);
      openColumns.set(place.columnsIndex, columnContents);
      const columns = ours[place.columnsIndex]!;
      blocks.push({ ...columns, content: (columns.content ?? []).map((column, columnIndex) => ({ ...column, type: COLUMN_NODE, content: columnContents![columnIndex]! })) });
    }
    columnContents[place.columnIndex]!.push(block);
  });
  const blankColumnsBefore = ours.filter(isBlankColumns);
  return blocks.flatMap((block) => {
    if (block.type !== COLUMNS_NODE) {
      return [block];
    }
    // 中身が全部消えた段組みは、段組みごと消す。元から空だった段組みは残す。
    return isBlankColumns(block) && !blankColumnsBefore.some((columns) => isSameJson(columns, block)) ? [] : [withFilledColumns(block)];
  });
}

const isBlankColumns = (block: JSONContent): boolean =>
  block.type === COLUMNS_NODE && (block.content ?? []).every((column) => (column.content ?? []).every(isEmptyParagraph));

// 中身の無くなった段には、空の段落を置く。
const withFilledColumns = (columns: JSONContent): JSONContent => ({
  ...columns,
  content: (columns.content ?? []).map((column) => ((column.content ?? []).length > 0 ? column : { ...column, content: [{ type: "paragraph" }] })),
});

async function mergeBlock({ ours, base, theirs }: ThreeWay<JSONContent>, reader: BlockReader): Promise<JSONContent> {
  const type = theirs.type ?? "";
  const attrs = mergeAttributes({ ours: ours.attrs, base: base.attrs, theirs: theirs.attrs });
  if (TEXT_BLOCK_NODES.includes(type)) {
    return { ...theirs, attrs, content: mergeInlineContent({ ours: ours.content, base: base.content, theirs: theirs.content }) };
  }
  if (type === "table") {
    return mergeTable({ ours, base, theirs }, (cell) => mergeCellContent(cell, reader));
  }
  if (LIST_NODES.includes(type)) {
    return { ...theirs, attrs, content: await mergeListItems({ ours, base, theirs }, reader) };
  }
  if (LIST_ITEM_NODES.includes(type) || QUOTE_NODES.includes(type)) {
    return { ...theirs, attrs, content: (await mergeBlocks({ ours: ours.content ?? [], base: base.content ?? [], theirs: theirs.content ?? [] }, reader)).blocks };
  }
  return { ...theirs, attrs };
}

async function mergeListItems({ ours, base, theirs }: ThreeWay<JSONContent>, reader: BlockReader): Promise<JSONContent[]> {
  const [ourItems, baseItems, theirItems] = [ours.content ?? [], base.content ?? [], theirs.content ?? []];
  if (ourItems.length !== baseItems.length) {
    return theirItems;
  }
  const input = { oldItems: baseItems, newItems: theirItems, keyOf: comparableJson, similarityOf: blockSimilarity };
  const alignment = pairMovedItems(alignSequences(input), input);
  return Promise.all(theirItems.map((theirItem, index) => {
    const oldIndex = alignment.get(index);
    if (oldIndex === undefined) {
      return theirItem;
    }
    const [ourItem, baseItem] = [ourItems[oldIndex]!, baseItems[oldIndex]!];
    return comparableJson(baseItem) === comparableJson(theirItem) ? ourItem : mergeBlock({ ours: ourItem, base: baseItem, theirs: theirItem }, reader);
  }));
}

// セルの中身。Markdown の表のセルは段落 1 つなので、段落 1 つだけのセルなら、書式を残して直せる。
export async function mergeCellContent({ ours, base, theirs }: ThreeWay<JSONContent>, reader: BlockReader): Promise<JSONContent["content"]> {
  const [ourBlock, ...otherBlocks] = ours.content ?? [];
  const [baseBlock, theirBlock] = [base.content?.[0], theirs.content?.[0]];
  if (!ourBlock || otherBlocks.length > 0 || !baseBlock || !theirBlock || ourBlock.type !== theirBlock.type) {
    return theirs.content;
  }
  return [await mergeBlock({ ours: ourBlock, base: baseBlock, theirs: theirBlock }, reader)];
}
