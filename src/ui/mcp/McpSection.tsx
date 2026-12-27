// 設定の画面の MCP の欄（AI のクライアントからメモを操作する窓口）。PC 版にだけ同梱する。

import { useState } from "react";
import { MCP_PORT_RANGE, type McpSettings, newMcpToken } from "../../core/vault/mcpSettings";
import { translate } from "../i18n/translate";
import type { McpGatewayControl } from "./useMcpGateway";
import { mcpEndpointUrl } from "../platform/mcpGateway";
import { useDialogs } from "../shared/DialogProvider";
import { useAsyncAction } from "../shared/useAsyncAction";
import { SettingNumberRow } from "../settings/SettingNumberRow";
import { SettingCheckboxRow } from "../settings/SettingRow";

export function McpSection({ gateway }: { gateway: McpGatewayControl }) {
  const { settings, errorMessage, updateSettings } = gateway;
  const [tokenShown, setTokenShown] = useState(false);
  const save = useAsyncAction(updateSettings);
  const dialogs = useDialogs();
  if (settings === null) {
    return null;
  }
  const change = (changes: Partial<McpSettings>) => void save.run((current) => ({ ...current, ...changes }));
  // 作り直すと、今のトークンでつないでいるクライアントは、その場で使えなくなる。
  const renewToken = async () => {
    if (await dialogs.confirm({ message: translate("mcp.renewTokenConfirm"), confirmLabel: translate("mcp.renewToken"), danger: true })) {
      change({ token: newMcpToken() });
    }
  };
  const authorizationHeader = `Authorization: Bearer ${tokenShown ? settings.token : "•".repeat(12)}`;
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
          <div className="field">
            <label>{translate("mcp.connection")}</label>
            <pre>{`${mcpEndpointUrl(settings.port)}\n${authorizationHeader}`}</pre>
            <span className="hint">{translate("mcp.connectionHint")}</span>
          </div>
          <div className="settings-actions">
            <button type="button" className="secondary-button" onClick={() => setTokenShown(!tokenShown)}>
              {translate(tokenShown ? "mcp.hideToken" : "mcp.showToken")}
            </button>
            <button type="button" className="secondary-button" onClick={() => void navigator.clipboard.writeText(settings.token)}>{translate("mcp.copyToken")}</button>
            <button type="button" className="danger-button" onClick={() => void renewToken()}>{translate("mcp.renewToken")}</button>
          </div>
          <SettingNumberRow controlId="mcp-port" label={translate("mcp.port")} hint={translate("mcp.portHint")}
            value={settings.port} range={MCP_PORT_RANGE} invalidMessage={translate("mcp.portInvalid", MCP_PORT_RANGE)} onSave={(port) => change({ port })} />
          <SettingCheckboxRow controlId="mcp-allow-permanent-delete" label={translate("mcp.allowPermanentDelete")} hint={translate("mcp.allowPermanentDeleteHint")}
            checked={settings.allowPermanentDelete} onChange={(allowPermanentDelete) => change({ allowPermanentDelete })} />
        </>
      )}
    </section>
  );
}
