// 左の列で、メモをドラッグして別の一覧（ノートブック・未指定・お気に入り・ゴミ箱）へ落とす操作。
// ドラッグしているメモは、ブラウザのドラッグのデータ（dataTransfer）に入れて運ぶ。画面の状態（sidebarDragState.ts）にも入れ、
// 落とし先を光らせるのに使う。選んだメモ（noteSelection.ts）の 1 つをドラッグしたら、選んだメモをまとめて運ぶ。

import type { NoteView } from "../../core/notes/noteQueries";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { translate } from "../i18n/translate";
import { showDragPreview } from "../shared/dragPreview";
import { carriesDraggedNotes, type DraggedNotes, readDraggedNotes, writeDraggedNotes } from "../shared/noteDragData";
import { beginSidebarDrag, endSidebarDrag, type SidebarDragState } from "./sidebarDragState";
import { type MovedNotes, moveNotesToView } from "./moveNotesToView";
import { readNoteSelection, resetNoteSelection } from "./noteSelection";
import { viewKey } from "./useWorkspaceNavigation";

type NoteDragInput = {
  noteId: string;
  title: string;
  fromView: NoteView;
};

export function startNoteDrag(event: React.DragEvent, { noteId, title, fromView }: NoteDragInput): void {
  const selectedIds = readNoteSelection().noteIds;
  // 選んでいないメモをドラッグしたら、そのメモだけを運ぶ。
  const noteIds = selectedIds.includes(noteId) ? selectedIds : [noteId];
  const dragged: DraggedNotes = { noteIds };
  writeDraggedNotes(event.dataTransfer, dragged);
  showDragPreview(event, noteIds.length === 1 ? title : translate("sidebar.draggedNotes", { count: noteIds.length }));
  beginSidebarDrag({ kind: "notes", ...dragged, fromViewKey: viewKey(fromView) });
}

export function isNoteDrag(event: React.DragEvent): boolean {
  return carriesDraggedNotes(event.dataTransfer);
}

// メモを落とせる一覧か。タグは本文から決まるので、落としても付けられない。
export function acceptsNoteDrop(view: NoteView): boolean {
  return view.kind !== "tag";
}

// いまドラッグしているメモを、この一覧へ落とせるか。始めた一覧そのものへ落としても何も変わらないので、落とし先にしない。
// 「すべてのメモ」へは、ゴミ箱から戻すときだけ落とせる（ノートブックの外へ出すのは「未指定」へ落とす）。
export function canDropDraggedNote(view: NoteView, dragState: SidebarDragState | null): boolean {
  if (dragState?.dragged.kind !== "notes" || !acceptsNoteDrop(view) || dragState.dragged.fromViewKey === viewKey(view)) {
    return false;
  }
  return view.kind !== "all" || dragState.dragged.fromViewKey === viewKey({ kind: "trash" });
}

type NoteDropActions = {
  repository: NoteRepository;
  // ゴミ箱に入れる操作。取り消せる知らせを出すもの（useTrashWithUndo）を呼び出し側が渡す。
  moveToTrash: (noteIds: string[]) => Promise<void>;
  // ゴミ箱のほかの一覧へ動かしたあとに呼ぶ。取り消せる知らせを出すもの（useMovedNotesToast）を呼び出し側が渡す。
  onMoved: (moved: MovedNotes) => void;
};

// 落とした先に合わせてメモを変える。落としたあとは、選択を外す（選んだメモは別の一覧へ移っている）。
export async function dropNoteOnView(event: React.DragEvent, view: NoteView, { repository, moveToTrash, onMoved }: NoteDropActions): Promise<void> {
  const dragged = readDraggedNotes(event.dataTransfer);
  endSidebarDrag();
  if (dragged === null) {
    return;
  }
  resetNoteSelection();
  if (view.kind === "trash") {
    await moveToTrash(dragged.noteIds.filter((noteId) => repository.note(noteId)?.content.trashedAt === null));
    return;
  }
  const moved = await moveNotesToView(repository, dragged.noteIds, view);
  if (moved !== null) {
    onMoved(moved);
  }
}
