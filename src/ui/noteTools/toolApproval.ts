// 行う前に利用者へ見せて、許可してもらうツールの呼び出し（AI のチャットと MCP）。

import type { PreparedNoteToolCall } from "./noteTool";

// 承認を求める 1 件。bodyChange と addedMarkdown は、カードで見せる本文の変わる所。
export type ToolApprovalItem = { toolCallId: string; toolName: string } & Pick<PreparedNoteToolCall, "preview" | "bodyChange" | "addedMarkdown">;

// 利用者の答えを待っている承認。decide に、承認した呼び出しの ID を渡す。
export type PendingToolApproval = { items: ToolApprovalItem[]; decide: (approvedToolCallIds: ReadonlySet<string>) => void };
