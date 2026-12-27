// MCP で受け付ける AI クライアント 1 つの設定。開くと、接続情報（トークン）と、できることの設定が出る。

import { useState } from "react";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { isMcpClientExpired, type McpClient, newMcpToken } from "../../core/vault/mcpSettings";
import { translate } from "../i18n/translate";
import { mcpEndpointUrl } from "../platform/mcpGateway";
import { SettingCheckboxRow } from "../settings/SettingRow";
import { useDialogs } from "../shared/DialogProvider";
import { DisclosureChevron } from "../shared/DisclosureChevron";
import { formatShortDate } from "../shared/formatTime";
import { McpClientAccessSettings } from "./McpClientAccessSettings";

const HIDDEN_TOKEN = "•".repeat(12);

// クライアントに設定する、URL とヘッダー。
const connectionInfo = (port: number, token: string): string => `${mcpEndpointUrl(port)}\nAuthorization: Bearer ${token}`;

type McpClientCardProps = {
  client: McpClient;
  port: number;
  repository: NoteRepository;
  permittedToolNames: string[];
  initiallyOpen: boolean;
  onChange: (changes: Partial<McpClient>) => void;
  onRemove: () => void;
};

// 開かなくても分かる、できることの要約。
function limitsText(client: McpClient): string {
  const limits = [
    ...(client.readOnly ? [translate("mcp.client.readOnlyBadge")] : []),
    ...(client.notebookIds === null ? [] : [translate("mcp.client.notebooksBadge")]),
    ...(client.expiresAt === null ? [] : [translate(isMcpClientExpired(client, new Date()) ? "mcp.client.expired" : "mcp.client.expiresOn", { date: formatShortDate(client.expiresAt) })]),
  ];
  return limits.join(" · ");
}

export function McpClientCard({ client, port, repository, permittedToolNames, initiallyOpen, onChange, onRemove }: McpClientCardProps) {
  const [isOpen, setOpen] = useState(initiallyOpen);
  const [tokenShown, setTokenShown] = useState(false);
  const dialogs = useDialogs();
  const rename = async () => {
    const name = await dialogs.prompt({
      title: translate("mcp.client.rename"), message: translate("mcp.client.name"), confirmLabel: translate("common.save"), initialValue: client.name,
      findProblem: (typed) => (typed.trim() === "" ? translate("mcp.client.nameRequired") : null),
    });
    if (name !== null) {
      onChange({ name: name.trim() });
    }
  };
  // 作り直すと、今のトークンでつないでいるクライアントは、その場で使えなくなる。
  const renewToken = async () => {
    if (await dialogs.confirm({ message: translate("mcp.renewTokenConfirm", { name: client.name }), confirmLabel: translate("mcp.renewToken"), danger: true })) {
      onChange({ token: newMcpToken() });
    }
  };
  const remove = async () => {
    if (await dialogs.confirm({ message: translate("mcp.client.removeConfirm", { name: client.name }), confirmLabel: translate("common.delete"), danger: true })) {
      onRemove();
    }
  };
  return (
    <details className="mcp-client" open={isOpen} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><DisclosureChevron /><strong>{client.name}</strong><span className="hint">{limitsText(client)}</span></summary>
      <div className="mcp-settings-rows">
        <div className="field">
          <span className="field-label">{translate("mcp.connection")}</span>
          <pre>{connectionInfo(port, tokenShown ? client.token : HIDDEN_TOKEN)}</pre>
          <span className="hint">{translate("mcp.connectionHint")}</span>
        </div>
        <div className="mcp-client-actions">
          <button type="button" className="secondary-button" onClick={() => setTokenShown(!tokenShown)}>{translate(tokenShown ? "mcp.hideToken" : "mcp.showToken")}</button>
          <button type="button" className="secondary-button" onClick={() => void navigator.clipboard.writeText(connectionInfo(port, client.token))}>{translate("mcp.copyConnection")}</button>
          <button type="button" className="danger-button" onClick={() => void renewToken()}>{translate("mcp.renewToken")}</button>
        </div>
        <SettingCheckboxRow controlId={`mcp-read-only-${client.id}`} label={translate("mcp.client.readOnly")} hint={translate("mcp.client.readOnlyHint")}
          checked={client.readOnly} onChange={(readOnly) => onChange({ readOnly })} />
        <McpClientAccessSettings client={client} repository={repository} permittedToolNames={permittedToolNames} onChange={onChange} />
        <div className="mcp-client-actions">
          <button type="button" className="secondary-button" onClick={() => void rename()}>{translate("mcp.client.rename")}</button>
          <button type="button" className="danger-button" onClick={() => void remove()}>{translate("mcp.client.remove")}</button>
        </div>
      </div>
    </details>
  );
}
