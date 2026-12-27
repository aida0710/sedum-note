// 左の列のメモの 1 行。押すと開く（ノートブックの木の中では仮のタブで。tabState.ts）。中クリックは、いつも普通のタブで開く。
// Ctrl（Mac では Command）を押しながら押すと、別のウィンドウで開く（別のウィンドウを開けない Android のアプリでは、普通のタブ）。
// ダブルクリックで名前を変え、仮のタブも普通のタブにする。
// 「…」か右クリックでメニュー（名前の変更・お気に入り・ピン留め・ノートブックへの移動・ゴミ箱）を出し、
// ドラッグして別の一覧へ落とせる。Shift を押しながら押すと、開かずに範囲を選ぶ（noteSelection.ts）。

import { FolderInput, MoreHorizontal, Pencil, Pin, PinOff, RotateCcw, Star, StarOff, Trash2 } from "lucide-react";
import { memo, useMemo, useState } from "react";
import type { NoteView } from "../../core/notes/noteQueries";
import { searchSnippetOf } from "../../core/notes/noteSearchSnippet";
import type { LiveNote } from "../../core/notes/noteRecords";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { describeError } from "../i18n/describeError";
import { translate } from "../i18n/translate";
import { canOpenNoteWindows, openNoteInNewWindow } from "../platform/noteWindows";
import type { LanguageChoice } from "../preferences/devicePreferences";
import { useCurrentSpaceId } from "../session/currentSpace";
import { useDialogs } from "../shared/DialogProvider";
import { PopupMenu } from "../shared/PopupMenu";
import { isApplePlatform } from "../shared/shortcutKeys";
import { useToast } from "../shared/ToastProvider";
import { MoveNotesDialog } from "./MoveNotesDialog";
import { startNoteDrag } from "./noteDrag";
import { useSidebarDragState } from "./sidebarDragState";
import { resetNoteSelection, selectNoteRange, useNoteSelection } from "./noteSelection";
import { SelectedNotesMenu } from "./SelectedNotesMenu";
import { extendNoteSelectionByKey, focusViewRowOfNote, isUnmodifiedKey, rowBesideNotesToRemove } from "./sidebarKeyboard";
import { SidebarNameRow } from "./SidebarNameRow";
import { treeDepthStyle } from "../shared/treeDepthStyle";
import { useRowFocusAfterNaming } from "./useRowFocusAfterNaming";
import { useTrashWithUndo } from "./useTrashWithUndo";
import { viewKey } from "./useWorkspaceNavigation";
import { ICON_SIZE } from "../shared/iconSizes";
import { withReadableDueMarks } from "../shared/readableDueMarks";
import { noteDisplayTitle } from "../shared/noteDisplayTitle";

// MouseEvent.button の中ボタン（ホイール）。
const MIDDLE_BUTTON = 1;

type SidebarNoteRowProps = {
  note: LiveNote;
  // この行が並んでいる一覧。ドラッグで「どこから移すか」を決めるのに使う。
  view: NoteView;
  // この一覧に並んでいるメモの ID（上から順）。Shift で範囲を選ぶのに使う。
  listedNoteIds: string[];
  // このメモが並ぶ一覧の行の、段の深さ。null は、木の外（検索の結果）。
  depth: number | null;
  // タブで開いているメモ（か設定などのタブ）の ID。
  activeTab: string | null;
  // 普通に押したとき（Enter も）。木の中は仮のタブで、検索の結果は普通のタブで開く。
  openNote: (noteId: string) => void;
  // 中クリックしたときと、別のウィンドウを開けない所で Ctrl（Mac では Command）を押しながら押したとき。いつも普通のタブで開く。
  openNoteInNewTab: (noteId: string) => void;
  // ダブルクリックしたとき。仮のタブで開いていたら、普通のタブにする。
  keepPreviewTab: (tabId: string) => void;
  repository: NoteRepository;
  // まだ同期先へ送っていないか。
  unsynced: boolean;
  // 画面の言語の設定。行は描き直しを省くので、言語を変えたときに描き直すために受け取る。
  language: LanguageChoice;
  // 検索の結果の行だけに渡す、本文の文字と、探した言葉（文字をそろえたもの）。本文の中で当たった所を、題の下に添える。
  // 抜き出しは行が作る（渡す側で作ると、渡すたびに別の値になって、行の描き直しを省けない）。
  searchedText?: string;
  searchWords?: readonly string[];
};

// 行は 1 つの一覧に 2,000 件並ぶことがある。本文を打つたびに全部の行を描き直すと、1 文字ごとに数十 ms 止まるので、
// 受け取る値が変わらない行は描き直さない。view は描くたびに作り直される入れ物なので、指す一覧（viewKey）で比べる。
function isSameRow(previous: SidebarNoteRowProps, next: SidebarNoteRowProps): boolean {
  const propNames = new Set([...Object.keys(previous), ...Object.keys(next)]) as Set<keyof SidebarNoteRowProps>;
  return [...propNames].every((name) => (name === "view" ? viewKey(previous.view) === viewKey(next.view) : Object.is(previous[name], next[name])));
}

export const SidebarNoteRow = memo(SidebarNoteRowContent, isSameRow);

function SidebarNoteRowContent({ note, view, listedNoteIds, depth, activeTab, openNote, openNoteInNewTab, keepPreviewTab, repository, unsynced, searchedText, searchWords }: SidebarNoteRowProps) {
  const dialogs = useDialogs();
  const showToast = useToast();
  const spaceId = useCurrentSpaceId();
  const moveToTrash = useTrashWithUndo(repository);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [renaming, setRenaming] = useState(false);
  // 移動先を選ぶダイアログを開いているあいだの、移すメモ。
  const [noteIdsToMove, setNoteIdsToMove] = useState<string[] | null>(null);
  const rowButton = useRowFocusAfterNaming(renaming);
  const { content } = note;
  const inTrash = content.trashedAt !== null;
  const title = noteDisplayTitle(note);
  const snippet = useMemo(() => (searchedText === undefined || searchWords === undefined ? null : searchSnippetOf(searchedText, searchWords)), [searchedText, searchWords]);
  // この行からドラッグしている間は、元の行を薄くする（持ち上げたことが分かるように）。
  const dragged = useSidebarDragState()?.dragged;
  const isDragged = dragged?.kind === "notes" && dragged.noteIds.includes(note.id) && dragged.fromViewKey === viewKey(view);
  const selection = useNoteSelection();
  const isSelected = selection.noteIds.includes(note.id);

  if (renaming) {
    return (
      <SidebarNameRow rowKind="note" depth={depth} initialName={content.title} placeholder={translate("editor.titlePlaceholder")} onDone={(title) => {
        setRenaming(false);
        if (title !== null && title !== content.title) {
          void repository.updateNote(note.id, { title });
        }
      }} />
    );
  }
  const choose = (action: () => unknown) => () => {
    setMenuAnchor(null);
    void action();
  };
  const removePermanently = async () => {
    const accepted = await dialogs.confirm({
      message: translate("editor.removePermanentlyConfirm"), confirmLabel: translate("editor.removePermanently"), danger: true,
    });
    if (accepted) {
      await repository.removeNotePermanently(note.id);
    }
    return accepted;
  };
  const openInNewWindow = () => {
    if (!canOpenNoteWindows()) {
      openNoteInNewTab(note.id);
      return;
    }
    openNoteInNewWindow({ noteId: note.id, spaceId, title }).catch((error: unknown) => showToast({ message: describeError(error) }));
  };
  const selectOrOpen = (event: React.MouseEvent) => {
    if (event.shiftKey) {
      selectNoteRange(note.id, { orderedIds: listedNoteIds, openNoteId: activeTab });
      return;
    }
    resetNoteSelection(note.id);
    if (isApplePlatform() ? event.metaKey : event.ctrlKey) {
      openInNewWindow();
    } else {
      openNote(note.id);
    }
  };
  // 選んだメモの 1 つを右クリックしたら、選んだメモをまとめて扱うメニューを出す。
  const opensSelectionMenu = isSelected && selection.noteIds.length > 1;
  const rowClassName = ["tree-note", activeTab === note.id && "active", isSelected && "selected", snippet && "with-snippet", content.title === "" && "untitled", depth === null && "unindented"].filter(Boolean).join(" ");
  // Delete: 選んだメモの 1 つなら選んだメモをまとめて、そうでなければこのメモを、ゴミ箱に入れる（ゴミ箱の中では、確かめてから完全に削除する）。
  // 消したあとは、次の行へフォーカスを移す（確認をやめたら、移さない）。
  const removeByKey = async (row: HTMLElement) => {
    if (inTrash) {
      const nextRow = rowBesideNotesToRemove(row, [note.id]);
      if (await removePermanently()) {
        nextRow?.focus();
      }
      return;
    }
    // 選んだあとで消えたメモと、もうゴミ箱にあるメモは除く（右クリックのメニューと同じ）。
    const noteIds = (isSelected ? selection.noteIds : [note.id]).filter((noteId) => repository.note(noteId)?.content.trashedAt === null);
    const nextRow = rowBesideNotesToRemove(row, noteIds);
    // 選択は外す。ゴミ箱に入れたメモを選んだままにすると、次のドラッグで一緒に運んで、ゴミ箱から戻してしまう。
    resetNoteSelection();
    await moveToTrash(noteIds);
    nextRow?.focus();
  };
  return (
    <>
      <div className={`nav-row${isDragged ? " dragging" : ""}`} onContextMenu={(event) => { event.preventDefault(); setMenuAnchor(event.currentTarget); }}>
        <button ref={rowButton} className={rowClassName} style={treeDepthStyle(depth)} title={title} data-note-id={note.id} aria-pressed={selection.noteIds.length > 0 ? isSelected : undefined}
          draggable onDragStart={(event) => startNoteDrag(event, { noteId: note.id, title, fromView: view })}
          onClick={selectOrOpen}
          onAuxClick={(event) => {
            if (event.button === MIDDLE_BUTTON) {
              resetNoteSelection(note.id);
              openNoteInNewTab(note.id);
            }
          }}
          onDoubleClick={() => {
            keepPreviewTab(note.id);
            setRenaming(true);
          }} onKeyDown={(event) => {
            focusViewRowOfNote(event, viewKey(view));
            extendNoteSelectionByKey(event, { noteId: note.id, listedNoteIds });
            if (event.key === "Escape") {
              resetNoteSelection(note.id);
            } else if (isUnmodifiedKey(event, "F2")) {
              setRenaming(true);
            } else if (isUnmodifiedKey(event, "Delete")) {
              void removeByKey(event.currentTarget);
            }
          }}>
          {unsynced && <span className="unsynced-dot" title={translate("editor.unsynced")} />}
          {snippet ? (
            <>
              <span className="tree-note-title">{title}</span>
              <span className="tree-note-snippet">{withReadableDueMarks(snippet.before)}<mark>{snippet.match}</mark>{withReadableDueMarks(snippet.after)}</span>
            </>
          ) : title}
        </button>
        <span className="row-actions">
          <button className="icon-button" aria-label={translate("sidebar.noteActions", { title })} aria-haspopup="menu"
            onClick={(event) => setMenuAnchor(event.currentTarget)}>
            <MoreHorizontal size={ICON_SIZE.button} />
          </button>
        </span>
        {menuAnchor && opensSelectionMenu && (
          <SelectedNotesMenu anchor={menuAnchor} noteIds={selection.noteIds} inTrash={inTrash} repository={repository} onMoveToNotebook={setNoteIdsToMove}
            onClose={() => setMenuAnchor(null)} />
        )}
        {menuAnchor && !opensSelectionMenu && (
          <PopupMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)}>
            <button className="menu-item" role="menuitem" onClick={choose(() => setRenaming(true))}><Pencil size={ICON_SIZE.row} />{translate("notebook.rename")}</button>
            {!inTrash && (
              <>
                <button className="menu-item" role="menuitem" onClick={choose(() => repository.updateNote(note.id, { bookmarked: !content.bookmarked }))}>
                  {content.bookmarked ? <StarOff size={ICON_SIZE.row} /> : <Star size={ICON_SIZE.row} />}{translate(content.bookmarked ? "editor.unbookmark" : "editor.bookmark")}
                </button>
                <button className="menu-item" role="menuitem" onClick={choose(() => repository.updateNote(note.id, { pinned: !content.pinned }))}>
                  {content.pinned ? <PinOff size={ICON_SIZE.row} /> : <Pin size={ICON_SIZE.row} />}{translate(content.pinned ? "editor.unpin" : "editor.pin")}
                </button>
                <button className="menu-item" role="menuitem" onClick={choose(() => setNoteIdsToMove([note.id]))}><FolderInput size={ICON_SIZE.row} />{translate("editor.moveToNotebook")}</button>
                <div className="menu-separator" />
                <button className="menu-item danger" role="menuitem" onClick={choose(() => moveToTrash([note.id]))}><Trash2 size={ICON_SIZE.row} />{translate("editor.moveToTrash")}</button>
              </>
            )}
            {inTrash && (
              <>
                <button className="menu-item" role="menuitem" onClick={choose(() => repository.restoreNoteFromTrash(note.id))}><RotateCcw size={ICON_SIZE.row} />{translate("editor.restore")}</button>
                <button className="menu-item danger" role="menuitem" onClick={choose(removePermanently)}><Trash2 size={ICON_SIZE.row} />{translate("editor.removePermanently")}</button>
              </>
            )}
          </PopupMenu>
        )}
      </div>
      {/* 行の外に置く。中に置くと、ダイアログの中の右クリックが行に届いて、行のメニューが開く。 */}
      {noteIdsToMove !== null && <MoveNotesDialog noteIds={noteIdsToMove} repository={repository} onClose={() => setNoteIdsToMove(null)} />}
    </>
  );
}
