// AI クライアント 1 つの「詳しい設定」。有効期限、操作の許可、使えるノートブック、抜き書き、使わせるツールを選ぶ。

import type { NoteRepository } from "../../core/notes/noteRepository";
import { isNotebookWithin } from "../../core/notes/noteQueries";
import type { AiToolPermissions } from "../../core/vault/aiSettings";
import type { McpClient } from "../../core/vault/mcpSettings";
import { ToolPermissionRows } from "../noteTools/ToolPermissionRows";
import { translate } from "../i18n/translate";
import { SettingCheckboxRow, SettingRow } from "../settings/SettingRow";
import { DisclosureChevron } from "../shared/DisclosureChevron";
import { formatShortDate } from "../shared/formatTime";
import { notebookTreeRows } from "../shared/notebookTreeRows";
import { treeDepthStyle } from "../shared/treeDepthStyle";

const DAY_MILLISECONDS = 24 * 60 * 60 * 1_000;
// 選べる有効期限（今日からの日数）。
const EXPIRY_DAYS = [30, 90, 365];
const NO_EXPIRY = "none";
const CURRENT_EXPIRY = "current";

type AccessSettingsProps = {
  client: McpClient;
  repository: NoteRepository;
  // 使わせないツールを選ぶ前の、使わせられるツールの名前。
  permittedToolNames: string[];
  onChange: (changes: Partial<McpClient>) => void;
};

const withMember = (list: readonly string[], member: string, isIncluded: boolean): string[] => [...list.filter((candidate) => candidate !== member), ...(isIncluded ? [member] : [])];

function ExpiryRow({ client, onChange }: Pick<AccessSettingsProps, "client" | "onChange">) {
  const choose = (value: string) => {
    if (value !== CURRENT_EXPIRY) {
      onChange({ expiresAt: value === NO_EXPIRY ? null : new Date(Date.now() + Number(value) * DAY_MILLISECONDS).toISOString() });
    }
  };
  return (
    <SettingRow controlId={`mcp-expiry-${client.id}`} label={translate("mcp.client.expiry")} hint={translate("mcp.client.expiryHint")}>
      {(control) => (
        <select {...control} value={client.expiresAt === null ? NO_EXPIRY : CURRENT_EXPIRY} onChange={(event) => choose(event.target.value)}>
          <option value={NO_EXPIRY}>{translate("mcp.client.noExpiry")}</option>
          {client.expiresAt !== null && <option value={CURRENT_EXPIRY}>{translate("mcp.client.expiresOn", { date: formatShortDate(client.expiresAt) })}</option>}
          {EXPIRY_DAYS.map((days) => <option key={days} value={days}>{translate("mcp.client.expiresInDays", { days })}</option>)}
        </select>
      )}
    </SettingRow>
  );
}

function NotebookChoice({ client, repository, onChange }: Omit<AccessSettingsProps, "permittedToolNames">) {
  const chosenIds = client.notebookIds;
  const notebooks = repository.notebooks();
  return (
    <>
      <SettingRow controlId={`mcp-notebooks-${client.id}`} label={translate("mcp.client.notebooks")} hint={translate("mcp.client.notebooksHint")}>
        {(control) => (
          <select {...control} value={chosenIds === null ? "all" : "chosen"} onChange={(event) => onChange({ notebookIds: event.target.value === "all" ? null : [] })}>
            <option value="all">{translate("mcp.client.allNotes")}</option>
            <option value="chosen">{translate("mcp.client.chosenNotebooks")}</option>
          </select>
        )}
      </SettingRow>
      {chosenIds !== null && (
        <div className="mcp-choices" role="group" aria-label={translate("mcp.client.chosenNotebooks")}>
          {notebookTreeRows(notebooks, "").map(({ notebook, depth }) => {
            // 選んだノートブックの中のノートブックは、いつも含まれる。
            const isInsideChosen = chosenIds.some((chosenId) => chosenId !== notebook.id && isNotebookWithin(notebooks, notebook.id, chosenId));
            return (
              <label key={notebook.id} className="checkbox-line mcp-notebook-choice" style={treeDepthStyle(depth)}>
                <input type="checkbox" checked={isInsideChosen || chosenIds.includes(notebook.id)} disabled={isInsideChosen}
                  onChange={(event) => onChange({ notebookIds: withMember(chosenIds, notebook.id, event.target.checked) })} />
                {notebook.content.name}
              </label>
            );
          })}
          {!notebooks.some(({ id }) => chosenIds.includes(id)) && <p className="hint">{translate("mcp.client.noNotebookChosen")}</p>}
        </div>
      )}
    </>
  );
}

function ToolChoice({ client, permittedToolNames, onChange }: Omit<AccessSettingsProps, "repository">) {
  const usedCount = permittedToolNames.filter((name) => !client.disabledTools.includes(name)).length;
  return (
    <details>
      <summary><DisclosureChevron />{translate("mcp.client.tools", { count: usedCount, total: permittedToolNames.length })}</summary>
      <div className="mcp-choices">
        {permittedToolNames.map((name) => (
          <label key={name} className="checkbox-line">
            <input type="checkbox" checked={!client.disabledTools.includes(name)} onChange={(event) => onChange({ disabledTools: withMember(client.disabledTools, name, !event.target.checked) })} />
            <code>{name}</code>
          </label>
        ))}
      </div>
    </details>
  );
}

const READ_ONLY_CATEGORIES: ReadonlyArray<keyof AiToolPermissions> = ["read"];

export function McpClientAccessSettings({ client, repository, permittedToolNames, onChange }: AccessSettingsProps) {
  return (
    <details>
      <summary><DisclosureChevron />{translate("mcp.client.details")}</summary>
      <div className="mcp-settings-rows">
        <ExpiryRow client={client} onChange={onChange} />
        <ToolPermissionRows controlIdPrefix={`mcp-permission-${client.id}`} permissions={client.permissions} categories={client.readOnly ? READ_ONLY_CATEGORIES : undefined}
          onChange={(permissions) => onChange({ permissions })} />
        <p className="hint">{translate("mcp.client.permissionsHint")}</p>
        <NotebookChoice client={client} repository={repository} onChange={onChange} />
        <SettingCheckboxRow controlId={`mcp-excerpts-${client.id}`} label={translate("mcp.client.excerpts")} hint={translate("mcp.client.excerptsHint")}
          checked={client.includesExcerpts} onChange={(includesExcerpts) => onChange({ includesExcerpts })} />
        <ToolChoice client={client} permittedToolNames={permittedToolNames} onChange={onChange} />
      </div>
    </details>
  );
}
