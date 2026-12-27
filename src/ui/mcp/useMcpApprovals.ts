// 「毎回確認」にしたクライアントの呼び出しを、アプリの画面で許可してもらうまで待つ。

import { useCallback, useEffect, useRef, useState } from "react";
import type { McpClient } from "../../core/vault/mcpSettings";
import { translate } from "../i18n/translate";
import { RESPONSE_TIMEOUT_MILLISECONDS } from "../platform/mcpGateway";
import { isNotificationPermitted, showNotification } from "../platform/systemNotifications";
import type { McpCallOrigin } from "./mcpCallOrder";
import type { McpApprovalAnswer, McpApprovalQuestion } from "./mcpNoteTools";

// 窓口が待つのをやめる前に、答えが無かったことをクライアントへ返せるだけの余裕。
const ANSWER_MARGIN_MILLISECONDS = 10_000;
// 通知の番号。続けて聞いても、OS の通知は 1 つにまとまる。
const APPROVAL_NOTIFICATION_ID = 2;

export type PendingMcpApproval = { id: number; clientName: string; question: McpApprovalQuestion; answer: (answer: McpApprovalAnswer) => void };

type AskInput = { client: McpClient; origin: McpCallOrigin; question: McpApprovalQuestion };

// ほかのアプリを使っている間は、画面のカードに気付けないので、OS の通知でも知らせる。
async function notifyUnlessFocused(clientName: string): Promise<void> {
  if (!document.hasFocus() && await isNotificationPermitted()) {
    showNotification({ id: APPROVAL_NOTIFICATION_ID, title: translate("mcp.approval.title", { client: clientName }), body: translate("mcp.approval.notification") });
  }
}

export function useMcpApprovals() {
  const [pendingApprovals, setPendingApprovals] = useState<PendingMcpApproval[]>([]);
  const lastId = useRef(0);
  const latestApprovals = useRef(pendingApprovals);
  latestApprovals.current = pendingApprovals;
  // ロックしたら、待っている呼び出しを終わらせる。
  useEffect(() => () => latestApprovals.current.forEach(({ answer }) => answer("unanswered")), []);

  const askForApproval = useCallback(({ client, origin, question }: AskInput) => new Promise<McpApprovalAnswer>((resolve) => {
    lastId.current += 1;
    const id = lastId.current;
    const answer = (given: McpApprovalAnswer) => {
      clearTimeout(timer);
      setPendingApprovals((approvals) => approvals.filter((approval) => approval.id !== id));
      resolve(given);
    };
    const timer = setTimeout(() => answer("unanswered"), origin.receivedAt + RESPONSE_TIMEOUT_MILLISECONDS - ANSWER_MARGIN_MILLISECONDS - Date.now());
    setPendingApprovals((approvals) => [...approvals, { id, clientName: client.name, question, answer }]);
    void notifyUnlessFocused(client.name).catch(() => undefined);
  }), []);
  return { pendingApprovals, askForApproval };
}
