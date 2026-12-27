// ツールの呼び出しを、会話の中の 1 行と承認のカードに出す文にする。

import { type MessageKey, translate } from "../i18n/translate";
import type { ShownFieldChange } from "../noteTools/noteFieldArguments";
import type { ShownNotebookChange } from "../noteTools/notebookTools";
import type { NoteToolPreview } from "../noteTools/noteTool";
import { formatDateTime } from "../shared/formatTime";
import type { AiToolActivity, AiToolActivityStatus } from "./aiToolCalls";

const titleText = (title: string): string => title || translate("sidebar.untitled");

const UPDATED_FIELD_KEYS = {
  title: "ai.tool.field.title",
  notebook: "ai.tool.field.notebook",
  pinned: "ai.tool.field.pinned",
  bookmarked: "ai.tool.field.bookmarked",
  template: "ai.tool.field.template",
  dueAt: "ai.tool.field.dueAt",
  property: "ai.tool.field.property",
} as const satisfies Record<ShownFieldChange["field"], MessageKey>;

// 変える項目の名前。プロパティは、そのプロパティの名前で書く。
export function updatedFieldText({ field, name }: Pick<ShownFieldChange, "field" | "name">): string {
  return name ?? translate(UPDATED_FIELD_KEYS[field]);
}

const joinedFields = (names: string[]): string => [...new Set(names)].join(translate("ai.tool.fieldSeparator"));

export const notebookFieldText = (field: ShownNotebookChange["field"]): string => translate(`ai.tool.notebookField.${field}`);

function searchDescription(preview: Extract<NoteToolPreview, { kind: "searchNotes" }>): string {
  if (preview.inTrash) {
    return translate("ai.tool.searchTrash");
  }
  if (preview.query !== null) {
    return translate("ai.tool.searchQuery", { query: preview.query });
  }
  if (preview.notebookName !== null) {
    return translate("ai.tool.searchNotebook", { name: preview.notebookName });
  }
  return preview.tag !== null ? translate("ai.tool.searchTag", { tag: preview.tag }) : translate("ai.tool.searchAll");
}

function additionDescription({ title, characterCount: count, heading, atStart }: Extract<NoteToolPreview, { kind: "appendToNote" }>): string {
  if (heading !== undefined) {
    return translate("ai.tool.addToNoteSection", { title: titleText(title), heading, count });
  }
  return translate(atStart ? "ai.tool.addToNoteStart" : "ai.tool.appendToNote", { title: titleText(title), count });
}

// 何をする呼び出しか。準備できなかった呼び出し（preview が無い）は、ツールの名前で書く。
export function toolCallDescription(preview: NoteToolPreview | null, toolName: string): string {
  if (preview === null) {
    return translate("ai.tool.unprepared", { name: toolName });
  }
  switch (preview.kind) {
    case "searchNotes":
      return searchDescription(preview);
    case "readNote":
      return translate("ai.tool.readNote", { title: titleText(preview.title) });
    case "listNotebooks":
      return translate("ai.tool.listNotebooks");
    case "listTags":
      return translate("ai.tool.listTags");
    case "listNoteLinks":
      return translate(preview.brokenOnly ? "ai.tool.listBrokenNoteLinks" : "ai.tool.listNoteLinks");
    case "readNoteLinks":
      return translate("ai.tool.readNoteLinks", { title: titleText(preview.title) });
    case "listDueItems":
      return translate("ai.tool.listDueItems");
    case "listSavedSearches":
      return translate("ai.tool.listSavedSearches");
    case "createSavedSearch":
      return translate("ai.tool.createSavedSearch", { name: preview.name });
    case "deleteSavedSearch":
      return translate("ai.tool.deleteSavedSearch", { name: preview.name });
    case "readNoteHistory":
      return translate("ai.tool.readNoteHistory", { title: titleText(preview.title) });
    case "restoreNoteVersion":
      return translate("ai.tool.restoreNoteVersion", { title: titleText(preview.title), time: formatDateTime(preview.writtenAt) });
    case "listBulkChanges":
      return translate("ai.tool.listBulkChanges");
    case "undoBulkChange":
      return translate("ai.tool.undoBulkChange", { count: preview.noteCount });
    case "exportNotes":
      return translate("ai.tool.exportNotes", { count: preview.noteCount });
    case "importNotes":
      return translate("ai.tool.importNotes", { count: preview.fileNames.length });
    case "createNote":
      return translate("ai.tool.createNote", { title: titleText(preview.title) });
    case "updateNote":
      return translate("ai.tool.updateNote", { title: titleText(preview.title), fields: joinedFields(preview.changes.map(updatedFieldText)) });
    case "updateNotes":
      return translate("ai.tool.updateNotes", { count: preview.noteCount, fields: joinedFields(preview.updates.flatMap(({ changes }) => changes.map(updatedFieldText))) });
    case "duplicateNote":
      return translate("ai.tool.duplicateNote", { title: titleText(preview.title) });
    case "createNoteFromTemplate":
      return translate("ai.tool.createNoteFromTemplate", { title: titleText(preview.title) });
    case "mergeNotes":
      return translate("ai.tool.mergeNotes", { title: titleText(preview.title), count: preview.noteCount });
    case "appendToNote":
      return additionDescription(preview);
    case "replaceNoteBody":
      return translate("ai.tool.replaceNoteBody", { title: titleText(preview.title) });
    case "checkBodyChange":
      return translate("ai.tool.checkBodyChange", { title: titleText(preview.title) });
    case "readNoteBlocks":
      return translate("ai.tool.readNote", { title: titleText(preview.title) });
    case "checkTasks":
      return translate(preview.checked ? "ai.tool.checkTasks" : "ai.tool.uncheckTasks", { title: titleText(preview.title), count: preview.taskCount });
    case "replaceTextInNotes":
      return translate("ai.tool.replaceTextInNotes", { oldText: preview.oldText, newText: preview.newText, noteCount: preview.noteCount, count: preview.replacementCount });
    case "checkTextReplacement":
      return translate("ai.tool.checkTextReplacement", { oldText: preview.oldText, newText: preview.newText });
    case "renameTag":
      return translate("ai.tool.renameTag", { tag: preview.tag, newTag: preview.newTag, noteCount: preview.noteCount });
    case "checkTagRename":
      return translate("ai.tool.checkTagRename", { tag: preview.tag, newTag: preview.newTag });
    case "editTable":
      return translate("ai.tool.editTable", { title: titleText(preview.title), operation: translate(`ai.tool.table.${preview.operation}`) });
    case "listAttachments":
      return translate("ai.tool.listAttachments");
    case "readAttachment":
      return translate("ai.tool.readAttachment", { title: titleText(preview.title), fileName: preview.fileName });
    case "addAttachment":
      return translate("ai.tool.addAttachment", { title: titleText(preview.title), fileName: preview.fileName });
    case "updateAttachment":
      return preview.newFileName === preview.fileName
        ? translate("ai.tool.layOutAttachment", { title: titleText(preview.title), fileName: preview.fileName })
        : translate("ai.tool.renameAttachment", { title: titleText(preview.title), fileName: preview.fileName, newFileName: preview.newFileName });
    case "moveNoteToTrash":
      return translate("ai.tool.moveNoteToTrash", { title: titleText(preview.title) });
    case "restoreNoteFromTrash":
      return translate("ai.tool.restoreNoteFromTrash", { title: titleText(preview.title) });
    case "moveNotesToTrash":
      return translate("ai.tool.moveNotesToTrash", { count: preview.noteCount });
    case "restoreNotesFromTrash":
      return translate("ai.tool.restoreNotesFromTrash", { count: preview.noteCount });
    case "deleteNotePermanently":
      return translate("ai.tool.deleteNotePermanently", { title: titleText(preview.title) });
    case "createNotebook":
      return translate("ai.tool.createNotebook", { name: preview.name });
    case "renameNotebook":
      return translate("ai.tool.renameNotebook", { before: preview.before, after: preview.after });
    case "updateNotebook":
      return translate("ai.tool.updateNotebook", { name: preview.name, fields: joinedFields(preview.changes.map(({ field }) => notebookFieldText(field))) });
    case "addNotebookProperty":
      return translate("ai.tool.addNotebookProperty", { notebook: preview.notebookName, name: preview.propertyName });
    case "changeNotebookProperty":
      return translate("ai.tool.changeNotebookProperty", { notebook: preview.notebookName, name: preview.propertyName });
    case "deleteNotebookProperty":
      return translate("ai.tool.deleteNotebookProperty", { notebook: preview.notebookName, name: preview.propertyName });
    case "deleteNotebook":
      return translate("ai.tool.deleteNotebook", { name: preview.name });
  }
}

// 様子の文。済んだときは、件数があれば件数を出す。
export function activityStatusText(activity: AiToolActivity): string | null {
  const status: AiToolActivityStatus = activity.status;
  if (status === "done") {
    return activity.resultSummary?.count === undefined ? null : translate("ai.tool.count", { count: activity.resultSummary.count });
  }
  return translate(`ai.tool.status.${status}`);
}

// 行を押したときに開くメモ（作った・読んだ・直したメモ）。無ければ null。
export function activityNoteId(activity: AiToolActivity): string | null {
  if (activity.resultSummary?.noteId !== undefined) {
    return activity.resultSummary.noteId;
  }
  return activity.preview !== null && "noteId" in activity.preview ? activity.preview.noteId : null;
}
