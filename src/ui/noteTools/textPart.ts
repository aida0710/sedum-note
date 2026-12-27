// 長い文（メモの本文、添付した文字のファイル）を、一部ずつ返す。

import type { ToolArguments } from "./noteTool";
import { boundedInteger } from "./toolArguments";

export type TextRange = { offset: number; maxCharacters: number };
export type TextPart = { part: string; offset?: number; totalCharacters?: number; truncated?: boolean; nextOffset?: number };

export function textRangeArgument(toolArguments: ToolArguments): TextRange {
  return {
    offset: boundedInteger(toolArguments, "offset", { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, fallback: 0 }),
    maxCharacters: boundedInteger(toolArguments, "maxCharacters", { minimum: 1, maximum: Number.MAX_SAFE_INTEGER, fallback: Number.MAX_SAFE_INTEGER }),
  };
}

// offset から maxCharacters 字まで。全体を返すときは part だけ。一部だけを返すときは、全体の長さと、続きがあれば次に読む位置を添える。
export function textPartOf(text: string, { offset, maxCharacters }: TextRange): TextPart {
  const part = text.slice(offset, offset + maxCharacters);
  const nextOffset = offset + part.length;
  if (offset === 0 && nextOffset >= text.length) {
    return { part };
  }
  const truncated = nextOffset < text.length;
  return { part, offset, totalCharacters: text.length, truncated, ...(truncated ? { nextOffset } : {}) };
}
