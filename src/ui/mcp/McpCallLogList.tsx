// MCP のクライアントが行った操作の一覧（いつ、どのクライアントが、何をしたか）。

import { useState } from "react";
import { MAX_MCP_CALL_RECORDS, type McpCallOutcome } from "../../core/vault/mcpCallLog";
import { toolCallDescription } from "../noteTools/toolCallDescription";
import { translate } from "../i18n/translate";
import { useDialogs } from "../shared/DialogProvider";
import { DisclosureChevron } from "../shared/DisclosureChevron";
import { formatDateTime } from "../shared/formatTime";
import { useAsyncAction } from "../shared/useAsyncAction";
import type { McpCallLogControl } from "./useMcpCallLog";

// 1 回に増やす行の数。
const SHOWN_RECORDS_STEP = 50;

const outcomeText = (outcome: McpCallOutcome): string | null => (outcome === "done" ? null : translate(outcome === "failed" ? "ai.tool.status.failed" : "mcp.callLog.rejected"));

export function McpCallLogList({ callLog: { records, clear } }: { callLog: McpCallLogControl }) {
  const [shownCount, setShownCount] = useState(SHOWN_RECORDS_STEP);
  const dialogs = useDialogs();
  const removeAll = useAsyncAction(clear);
  const confirmClear = async () => {
    if (await dialogs.confirm({ message: translate("mcp.callLog.clearConfirm"), confirmLabel: translate("common.delete"), danger: true })) {
      void removeAll.run(undefined);
    }
  };
  return (
    <details>
      <summary><DisclosureChevron />{translate("mcp.callLog")}</summary>
      <div className="mcp-settings-rows">
        <p className="hint">{translate("mcp.callLog.description", { count: MAX_MCP_CALL_RECORDS })}</p>
        {removeAll.errorMessage && <div className="form-error" role="alert">{removeAll.errorMessage}</div>}
        {records.length === 0 ? <p className="hint">{translate("mcp.callLog.empty")}</p> : (
          <>
            <ul className="mcp-call-log">
              {records.slice(0, shownCount).map((record) => (
                <li key={record.id} data-outcome={record.outcome}>
                  <span className="hint">{formatDateTime(record.calledAt)} · {record.clientName}</span>
                  <span>{toolCallDescription(record.preview, record.toolName)}</span>
                  {outcomeText(record.outcome) && <span className="hint">{outcomeText(record.outcome)}</span>}
                </li>
              ))}
            </ul>
            <div className="mcp-client-actions">
              {records.length > shownCount && <button type="button" className="secondary-button" onClick={() => setShownCount(shownCount + SHOWN_RECORDS_STEP)}>{translate("mcp.callLog.showMore")}</button>}
              <button type="button" className="danger-button" onClick={() => void confirmClear()}>{translate("mcp.callLog.clear")}</button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
