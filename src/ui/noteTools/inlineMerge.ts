// 1 つの段落（見出し・コード）の中の文字の、3 方向の突き合わせ（ours・base・theirs の意味は attributeMerge.ts）。
// 直していない文字は、文字色などの Markdown に無い書式ごと残す。書き換えた文字は、書き換える前の文字の全部に付いていた
// 書式を引き継ぎ、間に足した文字は、前後の両方に付いている書式を引き継ぐ。

import type { JSONContent } from "@tiptap/core";
import { mergeAttributes, type ThreeWay } from "./attributeMerge";
import { diffBlocks } from "./blockDiff";
import { allowedMarks, type InlineMark } from "../markdown/schemaFit";
import { comparableJson, isSameJson } from "./documentJson";

// 1 文字か、文字ではないノード（メモへのリンク、数式など）1 つ。
type InlineUnit = JSONContent;

const wordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" });

function inlineUnitsOf(content: JSONContent[]): InlineUnit[] {
  return content.flatMap((node) => (node.type === "text" ? [...(node.text ?? "")].map((character) => ({ ...node, text: character })) : [node]));
}

type InlineWord = { key: string; unitCount: number };

// 比べる単位（単語か、文字ではないノード）に分ける。1 文字ずつ比べると、別の文の同じ字がたまたま組になる。
function wordsOf(units: InlineUnit[], keyOfNode: (node: JSONContent) => string): InlineWord[] {
  const words: InlineWord[] = [];
  let text = "";
  const closeText = () => {
    for (const { segment } of wordSegmenter.segment(text)) {
      words.push({ key: segment, unitCount: [...segment].length });
    }
    text = "";
  };
  for (const unit of units) {
    if (unit.type === "text") {
      text += unit.text;
    } else {
      closeText();
      // 文字の単語と取り違えないよう、本文に出てこない字を頭に付ける。
      words.push({ key: `\u0000${keyOfNode(unit)}`, unitCount: 1 });
    }
  }
  closeText();
  return words;
}

// 番号の範囲 [oldStart, oldEnd) が [newStart, newEnd) に変わった所。
type UnitHunk = { oldStart: number; oldEnd: number; newStart: number; newEnd: number };
// unchanged は、新しい側の番号から元の側の番号への対応（書き換えたものと足したものは入らない）。
type UnitDiff = { unchanged: Map<number, number>; hunks: UnitHunk[] };

function diffUnits(oldUnits: InlineUnit[], newUnits: InlineUnit[], keyOfNode: (node: JSONContent) => string): UnitDiff {
  const oldWords = wordsOf(oldUnits, keyOfNode);
  const newWords = wordsOf(newUnits, keyOfNode);
  const unitCountOf = (words: InlineWord[]) => words.reduce((total, { unitCount }) => total + unitCount, 0);
  const unchanged = new Map<number, number>();
  const hunks: UnitHunk[] = [];
  let [oldUnit, newUnit, oldWord] = [0, 0, 0];
  const passUnchangedUntil = (oldWordEnd: number) => {
    for (const unitEnd = oldUnit + unitCountOf(oldWords.slice(oldWord, oldWordEnd)); oldUnit < unitEnd; oldUnit += 1, newUnit += 1) {
      unchanged.set(newUnit, oldUnit);
    }
  };
  for (const hunk of diffBlocks(oldWords.map(({ key }) => key), newWords.map(({ key }) => key))) {
    passUnchangedUntil(hunk.oldStart);
    const [oldStart, newStart] = [oldUnit, newUnit];
    oldUnit += unitCountOf(oldWords.slice(hunk.oldStart, hunk.oldEnd));
    newUnit += unitCountOf(newWords.slice(hunk.newStart, hunk.newEnd));
    hunks.push({ oldStart, oldEnd: oldUnit, newStart, newEnd: newUnit });
    oldWord = hunk.oldEnd;
  }
  passUnchangedUntil(oldWords.length);
  return { unchanged, hunks };
}

const markNamed = (unit: InlineUnit, type: string): InlineMark | undefined => unit.marks?.find((mark) => mark.type === type);

function withMarks(unit: InlineUnit, marks: InlineMark[]): InlineUnit {
  const { marks: _replaced, ...withoutMarks } = unit;
  const allowed = allowedMarks(marks);
  return allowed.length === 0 ? withoutMarks : { ...withoutMarks, marks: allowed };
}

function mergeUnit({ ours, base, theirs }: ThreeWay<InlineUnit>): InlineUnit {
  const types = new Set([...(theirs.marks ?? []), ...(ours.marks ?? [])].map((mark) => mark.type));
  const marks = [...types].flatMap((type) => {
    const theirMark = markNamed(theirs, type);
    const mark = isSameJson(markNamed(base, type), theirMark) ? markNamed(ours, type) : theirMark;
    return mark ? [mark] : [];
  });
  const merged = theirs.type === "text" ? theirs : { ...ours, attrs: mergeAttributes({ ours: ours.attrs, base: base.attrs, theirs: theirs.attrs }) };
  return withMarks(merged, marks);
}

type OriginalUnit = { ours: InlineUnit; base: InlineUnit };

// Markdown に書いてある書式のうち、隣の文字で今の本文にもっと詳しい指定があるもの（ハイライトの色など）は、それに合わせる。
function detailedMarks(marks: InlineMark[], neighbors: OriginalUnit[]): InlineMark[] {
  return marks.map((mark) => {
    const neighbor = neighbors.find(({ base }) => isSameJson(markNamed(base, mark.type), mark));
    return (neighbor && markNamed(neighbor.ours, mark.type)) ?? mark;
  });
}

// 渡した文字の全部に付いている、Markdown に無い書式。
function sharedUnwrittenMarks(units: OriginalUnit[]): InlineMark[] {
  const [first, ...rest] = units.map(({ ours, base }) => (ours.marks ?? []).filter((mark) => markNamed(base, mark.type) === undefined));
  return (first ?? []).filter((mark) => rest.every((marks) => marks.some((other) => isSameJson(other, mark))));
}

export function mergeInlineContent({ ours, base, theirs }: ThreeWay<JSONContent[] | undefined>): JSONContent[] {
  const [ourUnits, baseUnits, theirUnits] = [ours, base, theirs].map((content) => inlineUnitsOf(content ?? [])) as [InlineUnit[], InlineUnit[], InlineUnit[]];
  // 今の本文と、それを読み直したものとでは、文字ではないノードの属性が違うことがあるので、種類だけで比べる。
  const { unchanged: oursOfBase, hunks: misreadParts } = diffUnits(ourUnits, baseUnits, (node) => node.type ?? "");
  const { unchanged: baseOfTheirs } = diffUnits(baseUnits, theirUnits, comparableJson);
  const unitsAt = (baseIndex: number): OriginalUnit[] => {
    const [oursIndex, baseUnit] = [oursOfBase.get(baseIndex), baseUnits[baseIndex]];
    return oursIndex === undefined || baseUnit === undefined ? [] : [{ ours: ourUnits[oursIndex]!, base: baseUnit }];
  };
  const merged: InlineUnit[] = [];
  // Markdown にして読み直すと、文字が変わる所がある（「**値段。**です」は太字として読まれず、「**」が文字になる）。そこを AI が
  // 触っていなければ、今の本文の文字を残す。返す値は、読み飛ばす数。
  const keepMisreadPartAt = (theirIndex: number): number => {
    const baseIndex = baseOfTheirs.get(theirIndex) ?? (theirIndex === theirUnits.length ? baseUnits.length : -1);
    const part = misreadParts.find(({ newStart }) => newStart === baseIndex);
    const isJoined = theirIndex === 0 ? baseIndex === 0 : baseOfTheirs.get(theirIndex - 1) === baseIndex - 1;
    const length = part ? part.newEnd - part.newStart : 0;
    const isUntouched = Array.from({ length }, (_, offset) => baseOfTheirs.get(theirIndex + offset) === baseIndex + offset).every(Boolean);
    if (!part || !isUntouched || (length === 0 && !isJoined)) {
      return 0;
    }
    merged.push(...ourUnits.slice(part.oldStart, part.oldEnd));
    return length;
  };
  let index = keepMisreadPartAt(0);
  while (index < theirUnits.length) {
    const baseIndex = baseOfTheirs.get(index);
    if (baseIndex !== undefined) {
      const [original] = unitsAt(baseIndex);
      merged.push(original ? mergeUnit({ ...original, theirs: theirUnits[index]! }) : theirUnits[index]!);
      index += 1;
      index += keepMisreadPartAt(index);
      continue;
    }
    const start = index;
    while (index < theirUnits.length && !baseOfTheirs.has(index)) {
      index += 1;
    }
    const previousBase = baseOfTheirs.get(start - 1) ?? -1;
    const nextBase = baseOfTheirs.get(index) ?? baseUnits.length;
    const replaced = Array.from({ length: nextBase - previousBase - 1 }, (_, offset) => previousBase + 1 + offset).flatMap(unitsAt);
    const [before, after] = [unitsAt(previousBase), unitsAt(nextBase)];
    const isBetweenUnits = before.length > 0 && after.length > 0;
    const inheritedMarks = sharedUnwrittenMarks(replaced.length > 0 ? replaced : isBetweenUnits ? [...before, ...after] : []);
    const neighbors = [...replaced, ...before, ...after];
    merged.push(...theirUnits.slice(start, index).map((unit) => withMarks(unit, [...detailedMarks(unit.marks ?? [], neighbors), ...inheritedMarks])));
    index += keepMisreadPartAt(index);
  }
  return joinedTexts(merged);
}

// 隣り合う、同じ書式の文字を 1 つにつなぐ。
function joinedTexts(units: InlineUnit[]): JSONContent[] {
  const joined: JSONContent[] = [];
  for (const unit of units) {
    const last = joined[joined.length - 1];
    if (unit.type === "text" && last?.type === "text" && isSameJson(last.marks, unit.marks)) {
      joined[joined.length - 1] = { ...last, text: `${last.text}${unit.text}` };
    } else {
      joined.push(unit);
    }
  }
  return joined;
}
