// 承認を待っている、AI のツールの呼び出しをまとめた 1 枚のカード（AI のチャットの 1 つの答えの分か、MCP の 1 つの呼び出し）。
// 項目ごとに中身（本文は差分、題などは前と後）を見せ、選んだものだけを行うか、すべて行わないかを選ばせる。

import { ShieldQuestion } from "lucide-react";
import { useState } from "react";
import { translate } from "../i18n/translate";
import { AddedBodyLines, BodyChangeDiff } from "./BodyChangeDiff";
import type { PendingToolApproval, ToolApprovalItem } from "./toolApproval";
import { notebookFieldText, toolCallDescription, updatedFieldText } from "./toolCallDescription";
import type { DatabaseLayout } from "../../core/notes/databaseView";
import type { ShownFieldChange } from "./noteFieldArguments";
import type { ShownNotebookChange } from "./notebookTools";
import { formatDueTime } from "../shared/formatTime";
import { ICON_SIZE } from "../shared/iconSizes";
import type { NotebookColorName } from "../shared/notebookAppearance";

const YES_NO_FIELDS: ReadonlyArray<ShownFieldChange["field"]> = ["pinned", "bookmarked", "template"];

// 真偽値の前と後は "yes" / "no" で届く（noteTools/noteFieldArguments.ts）。
function changedValueText({ field }: ShownFieldChange, value: string): string {
  if (YES_NO_FIELDS.includes(field)) {
    return translate(value === "yes" ? "ai.approval.on" : "ai.approval.off");
  }
  if (value === "") {
    return translate("ai.approval.none");
  }
  return field === "dueAt" ? formatDueTime(value) : value;
}

const fieldChangeText = (change: ShownFieldChange): string =>
  translate("ai.approval.change", { field: updatedFieldText(change), before: changedValueText(change, change.before), after: changedValueText(change, change.after) });

function notebookValueText({ field }: ShownNotebookChange, value: string): string {
  if (value === "") {
    return translate("ai.approval.none");
  }
  switch (field) {
    case "color":
      return translate(`notebook.color.${value as NotebookColorName}`);
    case "view":
      return translate(`database.layout.${value as DatabaseLayout}`);
    default:
      return value;
  }
}

function ChangeList({ lines }: { lines: string[] }) {
  return <ul className="ai-approval-changes">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>;
}

function TargetNotes({ titles, noteCount }: { titles: string[]; noteCount: number }) {
  const joinedTitles = titles.map((title) => title || translate("sidebar.untitled")).join(translate("ai.approval.listSeparator"));
  const otherCount = noteCount - titles.length;
  return <p className="hint">{otherCount > 0 ? translate("ai.approval.targetNotesMore", { titles: joinedTitles, count: otherCount }) : translate("ai.approval.targetNotes", { titles: joinedTitles })}</p>;
}

function ApprovalDetails({ item }: { item: ToolApprovalItem }) {
  const { preview } = item;
  if (item.bodyChange) {
    return <BodyChangeDiff proposal={item.bodyChange} />;
  }
  switch (preview.kind) {
    case "createNote":
      return (
        <>
          <p className="hint">{translate("ai.approval.createNote", { count: preview.characterCount, notebook: preview.notebookName })}</p>
          <AddedBodyLines markdown={item.addedMarkdown ?? ""} />
        </>
      );
    case "appendToNote":
      return <AddedBodyLines markdown={item.addedMarkdown ?? ""} />;
    case "updateNote":
      return <ChangeList lines={preview.changes.map(fieldChangeText)} />;
    case "updateNotes": {
      const otherCount = preview.noteCount - preview.updates.length;
      const lines = preview.updates.map(({ title, changes }) => `${title || translate("sidebar.untitled")} — ${changes.map(fieldChangeText).join(translate("ai.approval.listSeparator"))}`);
      return <ChangeList lines={otherCount > 0 ? [...lines, translate("ai.approval.moreNotes", { count: otherCount })] : lines} />;
    }
    case "replaceTextInNotes":
    case "renameTag":
    case "restoreNotesFromTrash":
      return <TargetNotes {...preview} />;
    case "mergeNotes":
    case "moveNotesToTrash":
      return <><TargetNotes {...preview} /><p className="hint">{translate("ai.approval.trashNote")}</p></>;
    case "undoBulkChange":
      return <><TargetNotes {...preview} /><p className="hint">{translate("ai.approval.undoBulkChange")}</p></>;
    case "updateNotebook":
      return <ChangeList lines={preview.changes.map((change) => translate("ai.approval.change", { field: notebookFieldText(change.field), before: notebookValueText(change, change.before), after: notebookValueText(change, change.after) }))} />;
    case "addNotebookProperty":
    case "changeNotebookProperty": {
      const type = translate(`property.type.${preview.type}`);
      return (
        <p className="hint">
          {preview.type === "select" ? translate("ai.approval.propertyOptions", { type, options: preview.options.join(translate("ai.approval.listSeparator")) }) : translate("ai.approval.propertyType", { type })}
        </p>
      );
    }
    case "deleteNotebookProperty":
      return <p className="hint">{translate("ai.approval.deleteNotebookProperty")}</p>;
    case "moveNoteToTrash":
      return <p className="hint">{translate("ai.approval.trashNote")}</p>;
    case "deleteNotebook":
      return <p className="hint">{translate("ai.approval.deleteNotebook", { noteCount: preview.noteCount, childCount: preview.childCount })}</p>;
    case "deleteNotePermanently":
      return <p className="hint danger-text">{translate("ai.approval.deleteNotePermanently")}</p>;
    default:
      return null;
  }
}

type ToolApprovalCardProps = {
  approval: PendingToolApproval;
  // カードの見出し。省けば、チャットの AI の操作として出す。
  title?: string;
};

export function ToolApprovalCard({ approval, title = translate("ai.approval.title") }: ToolApprovalCardProps) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(approval.items.map((item) => item.toolCallId)));
  const isSingle = approval.items.length === 1;
  const toggle = (toolCallId: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) {
      next.add(toolCallId);
    } else {
      next.delete(toolCallId);
    }
    setSelected(next);
  };
  return (
    <div className="ai-edit ai-approval" role="group" aria-label={translate("ai.approval.label")}>
      <div className="ai-edit-summary"><ShieldQuestion size={ICON_SIZE.row} />{title}</div>
      {approval.items.map((item) => (
        <div key={item.toolCallId} className="ai-approval-item">
          {isSingle
            ? <div className="ai-approval-description">{toolCallDescription(item.preview, item.toolName)}</div>
            : (
              <label className="checkbox-line ai-approval-description">
                <input type="checkbox" checked={selected.has(item.toolCallId)} onChange={(event) => toggle(item.toolCallId, event.target.checked)} />
                {toolCallDescription(item.preview, item.toolName)}
              </label>
            )}
          <ApprovalDetails item={item} />
        </div>
      ))}
      <div className="ai-edit-actions">
        <button type="button" className="secondary-button" onClick={() => approval.decide(new Set())}>
          {translate(isSingle ? "ai.approval.reject" : "ai.approval.rejectAll")}
        </button>
        <button type="button" className="primary-button" disabled={selected.size === 0} onClick={() => approval.decide(selected)}>
          {translate(isSingle ? "ai.approval.apply" : "ai.approval.applySelected")}
        </button>
      </div>
    </div>
  );
}
