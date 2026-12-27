// 設定の「AI」のページの、チャットの AI に任せるメモの操作。

import type { AiToolPermissions } from "../../core/vault/aiSettings";
import { translate } from "../i18n/translate";
import { ToolPermissionRows } from "../noteTools/ToolPermissionRows";

type AiToolPermissionSettingsProps = {
  permissions: AiToolPermissions;
  onChange: (permissions: AiToolPermissions) => void;
};

export function AiToolPermissionSettings({ permissions, onChange }: AiToolPermissionSettingsProps) {
  return (
    <div className="ai-permissions" role="group" aria-labelledby="ai-permissions-heading">
      <h3 id="ai-permissions-heading">{translate("ai.permissions")}</h3>
      <p className="hint">{translate("ai.permissions.description")}</p>
      <ToolPermissionRows controlIdPrefix="ai-permission" permissions={permissions} onChange={onChange} />
    </div>
  );
}
