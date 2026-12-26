// 一覧やタブに出す、メモの名前。題を付けていないメモは、本文の 1 行目で見分けられるようにする。
// 見せるためだけの名前で、題として保存しない。書き出すファイルの名前・複製の題・OS に渡す通知の文には、題（content.title）を使う。

import { bodyLines } from "./bodyText";
import { replaceDueMarks } from "./dueTimes";
import type { LiveNote } from "./noteRecords";

// 本文の 1 行目を名前にするときの長さの上限（文字数）。改行の無い長い段落が、タブの説明や知らせの文を埋めないようにする。
const MAX_FIRST_LINE_LENGTH = 60;

// 題。無ければ本文の 1 行目。どちらも無ければ空の文字。
export function titleOrFirstLine({ content, body }: Pick<LiveNote, "content" | "body">): string {
  return content.title || firstLineOf(body);
}

function firstLineOf(body: LiveNote["body"]): string {
  for (const line of bodyLines(body)) {
    // 期限の印（「📅 2026-11-19 09:00」）は、名前に入れない。
    const characters = Array.from(replaceDueMarks(line, () => "").trim());
    if (characters.length > 0) {
      return characters.length <= MAX_FIRST_LINE_LENGTH ? characters.join("") : `${characters.slice(0, MAX_FIRST_LINE_LENGTH).join("")}…`;
    }
  }
  return "";
}
