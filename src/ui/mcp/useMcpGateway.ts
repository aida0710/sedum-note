// ロックを解除している間、設定で有効にしてあれば MCP の窓口を開く。ロックすると（この hook が外れると）閉じる。

import { useEffect, useMemo, useRef, useState } from "react";
import { handleMcpRequest, type McpHttpResponse, type McpServerDefinition } from "../../core/mcp/mcpServer";
import { type McpSettings, readMcpSettings, writeMcpSettings } from "../../core/vault/mcpSettings";
import type { UnlockedVault } from "../../core/vault/vaultSession";
import { describeErrorReason } from "../i18n/describeError";
import { type AcceptedMcpClient, type McpGatewayRequest, setMcpGatewayClients, startMcpGateway } from "../platform/mcpGateway";
import { useStoredValue } from "../shared/useStoredValue";
import { APP_VERSION } from "../update/appVersion";
import { createMcpNotePrompts } from "./mcpNotePrompts";
import { createMcpNoteResources } from "./mcpNoteResources";
import { createMcpNoteTools, NOTE_SERVER_INSTRUCTIONS } from "./mcpNoteTools";
import { createMcpToolRunner, type McpCallOrigin } from "./mcpToolRunner";

// 受け付けるクライアントは、トークンを知っているもの全部を 1 つに数える。
const acceptedClientsOf = (token: string): AcceptedMcpClient[] => [{ id: "default", token }];

export type McpGatewayControl = {
  // 読み込むまでは null。
  settings: McpSettings | null;
  // 開けなかった理由（ポートが使われている、など）。
  errorMessage: string | null;
  // 今の設定から次の設定を作って保存する（shared/useStoredValue.ts）。
  updateSettings: (change: (current: McpSettings) => McpSettings) => Promise<void>;
};

export function useMcpGateway(vault: UnlockedVault): McpGatewayControl {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { repository, masterKey, localStore } = vault;
  const source = useMemo(() => ({
    read: () => readMcpSettings(localStore, masterKey),
    write: (next: McpSettings) => writeMcpSettings(localStore, masterKey, next),
  }), [localStore, masterKey]);
  const { value: settings, update: updateSettings } = useStoredValue(source);

  const toolRunnerFor = useMemo(() => createMcpToolRunner(), [repository]);
  // 届いた要求に答えるサーバーの中身（ツールの一覧など）。設定やリポジトリが変わっても、窓口は開き直さずに中身だけ入れ替える
  // （開き直すと、クライアントがつないだままの接続に応答が返らなくなる）。
  const serverFor = useRef<((origin: McpCallOrigin) => McpServerDefinition) | null>(null);
  serverFor.current = settings === null ? null : (origin) => ({
    name: "sedum-note",
    version: APP_VERSION,
    instructions: NOTE_SERVER_INSTRUCTIONS,
    tools: createMcpNoteTools(repository, { allowPermanentDelete: settings.allowPermanentDelete }),
    resources: createMcpNoteResources(repository),
    prompts: createMcpNotePrompts(),
    runTool: toolRunnerFor(origin),
  });
  // 窓口を開くポート。無効なら null。
  const port = settings?.enabled ? settings.port : null;
  const token = settings?.token ?? "";
  const tokenRef = useRef(token);
  tokenRef.current = token;

  // 有効な間だけ、窓口を開く。
  useEffect(() => {
    if (port === null) {
      return;
    }
    let stop: (() => Promise<void>) | null = null;
    let cancelled = false;
    setErrorMessage(null);
    const handle = async (request: McpGatewayRequest): Promise<McpHttpResponse> =>
      serverFor.current === null ? { status: 503, body: "" } : handleMcpRequest(request, serverFor.current(request));
    startMcpGateway({ port, clients: acceptedClientsOf(tokenRef.current), handle }).then(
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

  // トークンを作り直したら、開いている窓口に伝える。
  useEffect(() => {
    if (port !== null) {
      void setMcpGatewayClients(acceptedClientsOf(token));
    }
  }, [port, token]);

  return { settings, errorMessage, updateSettings };
}
