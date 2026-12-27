// ロックを解除している間、設定で有効にしてあれば MCP の窓口を開く。ロックすると（この hook が外れると）閉じる。

import { useEffect, useMemo, useRef, useState } from "react";
import { exportBackup } from "../../core/backup/vaultBackup";
import { handleMcpRequest, type McpHttpResponse } from "../../core/mcp/mcpServer";
import { isMcpClientExpired, type McpClient, type McpSettings, readMcpSettings, writeMcpSettings } from "../../core/vault/mcpSettings";
import type { UnlockedVault } from "../../core/vault/vaultSession";
import { describeErrorReason } from "../i18n/describeError";
import { translate } from "../i18n/translate";
import { limitToNotebooks } from "../noteTools/notebookLimitedRepository";
import { type AcceptedMcpClient, type McpGatewayRequest, setMcpGatewayClients, startMcpGateway } from "../platform/mcpGateway";
import { saveBackupFile } from "../shared/saveBackupFile";
import { useStoredValue } from "../shared/useStoredValue";
import { APP_VERSION } from "../update/appVersion";
import { createMcpCallOrder } from "./mcpCallOrder";
import { createMcpNotePrompts } from "./mcpNotePrompts";
import { createMcpNoteResources } from "./mcpNoteResources";
import { createMcpNoteTools, type McpCallReport, permittedNoteTools, serverInstructionsFor } from "./mcpNoteTools";
import { type PendingMcpApproval, useMcpApprovals } from "./useMcpApprovals";
import { type McpCallLogControl, useMcpCallLog } from "./useMcpCallLog";

export type McpGatewayControl = {
  // 読み込むまでは null。
  settings: McpSettings | null;
  // 開けなかった理由（ポートが使われている、など）。
  errorMessage: string | null;
  // 今の設定から次の設定を作って保存する（shared/useStoredValue.ts）。
  updateSettings: (change: (current: McpSettings) => McpSettings) => Promise<void>;
  // 許可と使えるノートブックの設定で、クライアントに使わせられるツールの名前。
  permittedToolNames: (client: McpClient) => string[];
  callLog: McpCallLogControl;
  // 利用者の答えを待っている呼び出し。
  pendingApprovals: PendingMcpApproval[];
};

const NO_CLIENTS: McpClient[] = [];
const acceptedClientsOf = (clients: McpClient[]): AcceptedMcpClient[] => clients.map(({ id, token }) => ({ id, token }));

const refusal = (status: number, message: string): McpHttpResponse => ({ status, body: JSON.stringify({ error: message }) });

export function useMcpGateway(vault: UnlockedVault): McpGatewayControl {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { repository, masterKey, localStore } = vault;
  const source = useMemo(() => ({
    read: () => readMcpSettings(localStore, masterKey, translate("mcp.client.firstName")),
    write: (next: McpSettings) => writeMcpSettings(localStore, masterKey, next),
  }), [localStore, masterKey]);
  const { value: settings, update: updateSettings } = useStoredValue(source);
  const callLog = useMcpCallLog(vault);
  const { pendingApprovals, askForApproval } = useMcpApprovals();
  const callOrderOf = useMemo(() => createMcpCallOrder(), [repository]);
  const clients = settings?.clients ?? NO_CLIENTS;
  const saveBackup = () => saveBackupFile(() => exportBackup({ localStore, repository, now: new Date() }));

  const answer = async (request: McpGatewayRequest): Promise<McpHttpResponse> => {
    const client = clients.find(({ id }) => id === request.clientId);
    if (!client || isMcpClientExpired(client, new Date())) {
      return refusal(401, "this token has expired or was removed; the user can renew it in the settings of Sedum Note");
    }
    const reportCall = (report: McpCallReport) => callLog.addRecord(client.name, report);
    const usableRepository = client.notebookIds === null ? repository : limitToNotebooks(repository, client.notebookIds);
    const { runTool, inOrder } = callOrderOf(request);
    return handleMcpRequest(request, {
      name: "sedum-note",
      version: APP_VERSION,
      instructions: serverInstructionsFor(client),
      tools: createMcpNoteTools(usableRepository, { client, inOrder, reportCall, saveBackup, requestApproval: (question) => askForApproval({ client, origin: request, question }) }),
      resources: createMcpNoteResources({ repository: usableRepository, client, reportCall }),
      prompts: createMcpNotePrompts(),
      runTool,
    });
  };
  // 設定やリポジトリが変わっても、窓口は開き直さずに答え方だけ入れ替える
  // （開き直すと、クライアントがつないだままの接続に応答が返らなくなる）。
  const latestAnswer = useRef(answer);
  latestAnswer.current = answer;

  // 窓口を開くポート。無効なら null。
  const port = settings?.enabled ? settings.port : null;
  const latestClients = useRef(clients);
  latestClients.current = clients;

  // 有効な間だけ、窓口を開く。
  useEffect(() => {
    if (port === null) {
      return;
    }
    let stop: (() => Promise<void>) | null = null;
    let cancelled = false;
    setErrorMessage(null);
    startMcpGateway({ port, clients: acceptedClientsOf(latestClients.current), handle: (request) => latestAnswer.current(request) }).then(
      (started) => {
        if (cancelled) {
          void started();
        } else {
          stop = started;
        }
      },
      (error: unknown) => setErrorMessage(describeErrorReason(error)),
    );
    return () => {
      cancelled = true;
      void stop?.();
    };
  }, [port]);

  // クライアントを足す・消す、トークンを作り直したら、開いている窓口に伝える。
  useEffect(() => {
    if (port !== null) {
      void setMcpGatewayClients(acceptedClientsOf(clients));
    }
  }, [port, clients]);

  const permittedToolNames = (client: McpClient) => permittedNoteTools(repository, { client, saveBackup }).map(({ name }) => name);
  return { settings, errorMessage, updateSettings, permittedToolNames, callLog, pendingApprovals };
}
