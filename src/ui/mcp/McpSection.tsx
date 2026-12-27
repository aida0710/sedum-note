// 設定の画面の MCP の欄（AI のクライアントからメモを操作する窓口）。PC 版にだけ同梱する。

import { useState } from "react";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { MCP_PORT_RANGE, type McpClient, type McpSettings, newMcpClient } from "../../core/vault/mcpSettings";
import { translate } from "../i18n/translate";
import { SettingNumberRow } from "../settings/SettingNumberRow";
import { SettingCheckboxRow } from "../settings/SettingRow";
import { useDialogs } from "../shared/DialogProvider";
import { useAsyncAction } from "../shared/useAsyncAction";
import { McpCallLogList } from "./McpCallLogList";
import { McpClientCard } from "./McpClientCard";
import type { McpGatewayControl } from "./useMcpGateway";

export function McpSection({ gateway, repository }: { gateway: McpGatewayControl; repository: NoteRepository }) {
  const { settings, errorMessage, updateSettings, permittedToolNames, callLog } = gateway;
  const save = useAsyncAction(updateSettings);
  const dialogs = useDialogs();
  // いま足したクライアントは、接続情報をすぐ写せるよう、開いて見せる。
  const [addedClientId, setAddedClientId] = useState<string | null>(null);
  if (settings === null) {
    return null;
  }
  const change = (changes: Partial<McpSettings>) => void save.run((current) => ({ ...current, ...changes }));
  const changeClients = (changeList: (clients: McpClient[]) => McpClient[]) => void save.run((current) => ({ ...current, clients: changeList(current.clients) }));
  const addClient = async () => {
    const name = await dialogs.prompt({
      title: translate("mcp.client.add"), message: translate("mcp.client.name"), confirmLabel: translate("common.add"),
      findProblem: (typed) => (typed.trim() === "" ? translate("mcp.client.nameRequired") : null),
    });
    if (name !== null) {
      const client = newMcpClient(name.trim());
      setAddedClientId(client.id);
      changeClients((clients) => [...clients, client]);
    }
  };
  return (
    <section className="settings-section">
      <h2>{translate("settings.mcp")}</h2>
      <p>{translate("mcp.description")}</p>
      <p>{translate("mcp.privacyWarning")}</p>
      <SettingCheckboxRow controlId="mcp-enabled" label={translate("mcp.enable")} checked={settings.enabled} onChange={(enabled) => change({ enabled })} />
      {/* 設定を保存できなかった失敗は、窓口を開けなかった失敗と分けて、そのままの文で出す。 */}
      {errorMessage && <div className="form-error" role="alert">{translate("mcp.startFailed", { reason: errorMessage })}</div>}
      {save.errorMessage && <div className="form-error" role="alert">{save.errorMessage}</div>}
      {settings.enabled && (
        <>
          <SettingNumberRow controlId="mcp-port" label={translate("mcp.port")} hint={translate("mcp.portHint")}
            value={settings.port} range={MCP_PORT_RANGE} invalidMessage={translate("mcp.portInvalid", MCP_PORT_RANGE)} onSave={(port) => change({ port })} />
          <h3>{translate("mcp.clients")}</h3>
          <p className="hint">{translate("mcp.clients.description")}</p>
          {settings.clients.map((client) => (
            <McpClientCard key={client.id} client={client} port={settings.port} repository={repository} permittedToolNames={permittedToolNames(client)}
              initiallyOpen={settings.clients.length === 1 || client.id === addedClientId}
              onChange={(changes) => changeClients((clients) => clients.map((candidate) => (candidate.id === client.id ? { ...candidate, ...changes } : candidate)))}
              onRemove={() => changeClients((clients) => clients.filter(({ id }) => id !== client.id))} />
          ))}
          <div className="settings-actions">
            <button type="button" className="secondary-button" onClick={() => void addClient()}>{translate("mcp.client.add")}</button>
          </div>
        </>
      )}
      {(settings.enabled || callLog.records.length > 0) && <McpCallLogList callLog={callLog} />}
    </section>
  );
}
