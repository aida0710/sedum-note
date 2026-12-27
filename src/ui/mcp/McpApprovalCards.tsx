// 「毎回確認」にした AI クライアントの操作を許可するかを聞くカード。窓の右下に重ねて出す
// （ダイアログにすると、メモを書いている途中のフォーカスを奪い、Enter で読む前に決まってしまう）。

import { translate } from "../i18n/translate";
import { ToolApprovalCard } from "../noteTools/ToolApprovalCard";
import type { PendingMcpApproval } from "./useMcpApprovals";

export function McpApprovalCards({ approvals }: { approvals: PendingMcpApproval[] }) {
  return approvals.length === 0 ? null : (
    <div className="mcp-approvals" role="status">
      {approvals.map(({ id, clientName, question, answer }) => (
        <ToolApprovalCard key={id} title={translate("mcp.approval.title", { client: clientName })}
          approval={{ items: [{ toolCallId: String(id), ...question }], decide: (approvedIds) => answer(approvedIds.size > 0 ? "approved" : "rejected") }} />
      ))}
    </div>
  );
}
