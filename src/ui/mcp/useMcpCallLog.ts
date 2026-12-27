// MCP のクライアントの操作の記録（core/vault/mcpCallLog.ts）を、画面から読む・足す・消す。

import { useEffect, useMemo, useState } from "react";
import { newRandomId } from "../../core/crypto/randomId";
import { McpCallLog, type McpCallRecord } from "../../core/vault/mcpCallLog";
import type { UnlockedVault } from "../../core/vault/vaultSession";
import type { NoteToolPreview } from "../noteTools/noteTool";
import type { McpCallReport } from "./mcpNoteTools";

export type McpNoteCallRecord = McpCallRecord<NoteToolPreview>;

export type McpCallLogControl = {
  // 新しい順。
  records: McpNoteCallRecord[];
  addRecord: (clientName: string, report: McpCallReport) => void;
  clear: () => Promise<void>;
};

export function useMcpCallLog({ localStore, masterKey }: Pick<UnlockedVault, "localStore" | "masterKey">): McpCallLogControl {
  const [records, setRecords] = useState<McpNoteCallRecord[]>([]);
  const log = useMemo(() => new McpCallLog<NoteToolPreview>({ localStore, masterKey, show: setRecords }), [localStore, masterKey]);
  useEffect(() => {
    void log.load();
  }, [log]);
  return useMemo(() => ({
    records,
    addRecord: (clientName, report) => {
      // 記録を書けなくても（ロックした直後など）、呼び出しの結果はクライアントへ返す。
      void log.add({ id: newRandomId(), calledAt: new Date().toISOString(), clientName, ...report }).catch(() => undefined);
    },
    clear: () => log.clear(),
  }), [log, records]);
}
