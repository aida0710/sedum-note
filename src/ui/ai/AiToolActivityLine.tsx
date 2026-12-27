// AI の答えの中の、ツールの呼び出しの 1 行（「『沖縄』で検索（12 件）」「『旅行の計画』を読む」）。
// 対象のメモがあれば、押すとそのメモを開く。

import {
  AlarmClock, Bookmark, Copy, FileDiff, FileDown, FilePlus, FileText, FileUp, FolderPen, FolderPlus, FolderX, Hash, History, Link, List, ListChecks, type LucideIcon, Merge, Paperclip, PencilLine, Replace,
  RotateCcw, Search, Table, Trash2, Wrench,
} from "lucide-react";
import { translate } from "../i18n/translate";
import type { NoteToolPreview } from "../noteTools/noteTool";
import { toolCallDescription } from "../noteTools/toolCallDescription";
import type { AiToolActivity } from "./aiToolCalls";
import { activityNoteId, activityStatusText } from "./aiToolActivityText";
import { ICON_SIZE } from "../shared/iconSizes";

const ICONS: Record<NoteToolPreview["kind"], LucideIcon> = {
  searchNotes: Search,
  readNote: FileText,
  listNotebooks: List,
  listTags: List,
  createNote: FilePlus,
  updateNote: PencilLine,
  updateNotes: PencilLine,
  duplicateNote: Copy,
  createNoteFromTemplate: FilePlus,
  mergeNotes: Merge,
  listNoteLinks: Link,
  readNoteLinks: Link,
  listDueItems: AlarmClock,
  listSavedSearches: List,
  createSavedSearch: Bookmark,
  deleteSavedSearch: Bookmark,
  readNoteHistory: History,
  restoreNoteVersion: RotateCcw,
  listBulkChanges: History,
  undoBulkChange: RotateCcw,
  exportNotes: FileDown,
  importNotes: FileUp,
  createBackup: FileDown,
  renameTag: Hash,
  checkTagRename: FileDiff,
  appendToNote: PencilLine,
  replaceNoteBody: PencilLine,
  checkBodyChange: FileDiff,
  readNoteBlocks: FileText,
  checkTasks: ListChecks,
  replaceTextInNotes: Replace,
  checkTextReplacement: FileDiff,
  editTable: Table,
  listAttachments: List,
  readAttachment: Paperclip,
  addAttachment: Paperclip,
  updateAttachment: Paperclip,
  moveNoteToTrash: Trash2,
  restoreNoteFromTrash: RotateCcw,
  moveNotesToTrash: Trash2,
  restoreNotesFromTrash: RotateCcw,
  deleteNotePermanently: Trash2,
  createNotebook: FolderPlus,
  renameNotebook: FolderPen,
  updateNotebook: FolderPen,
  addNotebookProperty: FolderPen,
  changeNotebookProperty: FolderPen,
  deleteNotebookProperty: FolderPen,
  deleteNotebook: FolderX,
};

type AiToolActivityLineProps = {
  activity: AiToolActivity;
  // メモがまだあるか（消えたメモの行は押せなくする）。
  noteExists: (noteId: string) => boolean;
  onOpenNote: (noteId: string) => void;
  // 設定の「AI」のページ（操作の許可を選ぶ所）を開く。許可していなくて断った行に添える。
  onOpenAiSettings: () => void;
};

export function AiToolActivityLine({ activity, noteExists, onOpenNote, onOpenAiSettings }: AiToolActivityLineProps) {
  const Icon = activity.preview ? ICONS[activity.preview.kind] : Wrench;
  const status = activityStatusText(activity);
  const noteId = activityNoteId(activity);
  const content = (
    <>
      <Icon size={ICON_SIZE.chip} />
      <span className="ai-tool-description">{toolCallDescription(activity.preview, activity.toolName)}</span>
      {status && <span className="ai-tool-status">{status}</span>}
    </>
  );
  const line = noteId !== null && noteExists(noteId)
    ? <button type="button" className="ai-tool-activity" data-status={activity.status} onClick={() => onOpenNote(noteId)}>{content}</button>
    : <div className="ai-tool-activity" data-status={activity.status}>{content}</div>;
  if (activity.status !== "denied") {
    return line;
  }
  return (
    <>
      {line}
      <button type="button" className="text-button ai-tool-settings" onClick={onOpenAiSettings}>{translate("ai.openSettings")}</button>
    </>
  );
}
