// AI のチャットの、ツールの呼び出しの 1 行に出す様子と、押したときに開くメモ。何をする呼び出しかの文は noteTools/toolCallDescription.ts。

import { translate } from "../i18n/translate";
import type { AiToolActivity, AiToolActivityStatus } from "./aiToolCalls";

// 様子の文。済んだときは、件数があれば件数を出す。
export function activityStatusText(activity: AiToolActivity): string | null {
  const status: AiToolActivityStatus = activity.status;
  if (status === "done") {
    return activity.resultSummary?.count === undefined ? null : translate("ai.tool.count", { count: activity.resultSummary.count });
  }
  return translate(`ai.tool.status.${status}`);
}

// 行を押したときに開くメモ（作った・読んだ・直したメモ）。無ければ null。
export function activityNoteId(activity: AiToolActivity): string | null {
  if (activity.resultSummary?.noteId !== undefined) {
    return activity.resultSummary.noteId;
  }
  return activity.preview !== null && "noteId" in activity.preview ? activity.preview.noteId : null;
}
