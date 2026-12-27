// 本文を直した結果を、AI に返す形にする。直した所の前と後、消えた添付、失われた書式、消えたブロックの ID、読めなかったもの。

import type { BodyChangeProposal } from "./noteBodyChange";
import { markdownWarnings } from "./markdownWarnings";

// 直した所は AI も知っているので、どこが変わったかが分かる長さと数だけを返す（長い書き換えで、結果が本文の倍の長さになるため）。
const MAX_REPORTED_CHANGES = 50;
const MAX_REPORTED_CHARACTERS = 500;

function reportedText(blocks: string[]): string {
  const markdown = blocks.join("\n\n").trim();
  return markdown.length > MAX_REPORTED_CHARACTERS ? `${markdown.slice(0, MAX_REPORTED_CHARACTERS)}…` : markdown;
}

export function describeBodyChange({ isChanged, oldBlocks, newBlocks, hunks, losses, problems }: BodyChangeProposal) {
  return {
    changed: isChanged,
    changeCount: hunks.length,
    changes: hunks.slice(0, MAX_REPORTED_CHANGES).map(({ oldStart, oldEnd, newStart, newEnd }) => ({
      before: reportedText(oldBlocks.slice(oldStart, oldEnd)),
      after: reportedText(newBlocks.slice(newStart, newEnd)),
    })),
    ...losses,
    warnings: markdownWarnings(problems),
  };
}
