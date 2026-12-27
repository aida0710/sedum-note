// AI に任せるメモの操作を、種類ごとに選ぶ行（許可しない・毎回確認・確認せずに許可）。チャットと MCP のクライアントの両方で使う。

import { AI_TOOL_PERMISSIONS, type AiToolPermission, type AiToolPermissions } from "../../core/vault/aiSettings";
import { translate } from "../i18n/translate";
import { SettingRow } from "../settings/SettingRow";

const TOOL_CATEGORIES: ReadonlyArray<keyof AiToolPermissions> = ["read", "edit", "trash", "permanentDelete"];

type ToolPermissionRowsProps = {
  // 欄の id の先頭。同じ画面に何組も並べるとき、id が重ならないようにする。
  controlIdPrefix: string;
  permissions: AiToolPermissions;
  // 出す種類。省けば全部。
  categories?: ReadonlyArray<keyof AiToolPermissions>;
  onChange: (permissions: AiToolPermissions) => void;
};

export function ToolPermissionRows({ controlIdPrefix, permissions, categories = TOOL_CATEGORIES, onChange }: ToolPermissionRowsProps) {
  return categories.map((category) => (
    <SettingRow key={category} controlId={`${controlIdPrefix}-${category}`} label={translate(`ai.permission.${category}`)}
      hint={category === "permanentDelete" && permissions.permanentDelete === "allow" ? translate("ai.permission.permanentDeleteWarning") : undefined}>
      {(control) => (
        <select {...control} value={permissions[category]} onChange={(event) => onChange({ ...permissions, [category]: event.target.value as AiToolPermission })}>
          {AI_TOOL_PERMISSIONS.map((permission) => <option key={permission} value={permission}>{translate(`ai.permission.value.${permission}`)}</option>)}
        </select>
      )}
    </SettingRow>
  ));
}
