// 本文の一番上のブロックの並びを、見出しごとの節として読む。節は、見出しから、同じか上の段の次の見出しの前まで。

import type { JSONContent } from "@tiptap/core";
import { comparableText } from "./documentJson";
import { NoteToolError } from "./noteTool";

// ブロックの番号の範囲（最後の番号も含む）。
export type BlockRange = { first: number; last: number };

const headingLevelOf = (block: JSONContent): number | null => (block.type === "heading" ? Number(block.attrs?.level ?? 1) : null);
const isEmptyParagraph = (block: JSONContent | undefined): boolean => block?.type === "paragraph" && (block.content ?? []).length === 0;

export function sectionAt(blocks: JSONContent[], headingIndex: number): BlockRange {
  const level = headingLevelOf(blocks[headingIndex]!)!;
  const next = blocks.findIndex((block, index) => index > headingIndex && (headingLevelOf(block) ?? Number.POSITIVE_INFINITY) <= level);
  return { first: headingIndex, last: (next === -1 ? blocks.length : next) - 1 };
}

// 見出しの文字から、その節を探す。1 つに決まらなければ、今ある見出しを添えて断る。
export function sectionNamed(blocks: JSONContent[], heading: string): BlockRange {
  const headings = blocks.flatMap((block, index) => (headingLevelOf(block) === null ? [] : [{ index, text: comparableText(block).trim() }]));
  const wanted = heading.replace(/^#+\s+/, "").trim();
  const [found, ...others] = headings.filter(({ text }) => text === wanted);
  if (!found) {
    throw new NoteToolError(`there is no heading "${wanted}"; the headings are: ${headings.map(({ text }) => JSON.stringify(text)).join(", ") || "(none)"}`);
  }
  if (others.length > 0) {
    throw new NoteToolError(`${others.length + 1} headings read "${wanted}"; use get_note_blocks and edit_note_blocks, which point at blocks by number`);
  }
  return sectionAt(blocks, found.index);
}

// 足すブロックを入れる位置（この番号のブロックの前）。見出しがあればその節の、無ければ本文の、初めか終わり。
export function insertionIndex(blocks: JSONContent[], { heading, atStart }: { heading: string | undefined; atStart: boolean }): number {
  if (heading === undefined) {
    return atStart ? 0 : blocks.length;
  }
  const section = sectionNamed(blocks, heading);
  if (atStart) {
    return section.first + 1;
  }
  // 次の見出しとの間を空けている空の段落の、前に入れる（見出しより前には戻らない）。
  let index = section.last + 1;
  while (isEmptyParagraph(blocks[index - 1])) {
    index -= 1;
  }
  return index;
}
