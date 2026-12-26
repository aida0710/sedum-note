// 検索・リンク・コマンドパレットなどから開いたメモの場所を、左の列で示す。閉じた一覧の中にあれば開き、行が見える所まで送る。
// 示すのは開いたときの 1 回だけ。あとから利用者が一覧を閉じても、開き直さない。
// 検索の結果を出している間は木が無いので、検索を閉じて木に戻ったときに示す。

import { type RefObject, useEffect, useRef } from "react";
import type { RepositorySnapshot } from "../session/useRepositorySnapshot";
import { homeViewsOf } from "./noteHomeViews";
import { viewKey, type WorkspaceNavigation } from "./useWorkspaceNavigation";

type RevealOpenedNoteInput = {
  // 木の並ぶ、縦に送れる枠。
  scrollArea: RefObject<HTMLElement | null>;
  navigation: WorkspaceNavigation;
  snapshot: RepositorySnapshot;
  // 木を出しているか（検索の結果を出している間は false）。
  showsTree: boolean;
};

function isWithin(row: HTMLElement, scrollArea: HTMLElement): boolean {
  const [rowBox, areaBox] = [row.getBoundingClientRect(), scrollArea.getBoundingClientRect()];
  return rowBox.top >= areaBox.top && rowBox.bottom <= areaBox.bottom;
}

export function useRevealOpenedNote({ scrollArea, navigation, snapshot, showsTree }: RevealOpenedNoteInput): void {
  const { noteToReveal, setExpanded } = navigation;
  // 済んだ段階を、開いた回（serial）で覚える。一覧を開くのと、出てきた行まで送るのは、別の描画になる。
  const expandedFor = useRef(0);
  const finishedFor = useRef(0);
  // 新しいメモは、開いたあとで一覧に届くことがある。依存を並べず、示し終えるまでは描くたびに確かめる。
  useEffect(() => {
    const area = scrollArea.current;
    if (noteToReveal === null || noteToReveal.serial === finishedFor.current || !showsTree || area === null) {
      return;
    }
    const { noteId, serial } = noteToReveal;
    const rows = [...area.querySelectorAll<HTMLElement>(`button.tree-note[data-note-id="${CSS.escape(noteId)}"]`)];
    const [firstRow] = rows;
    if (firstRow !== undefined || expandedFor.current === serial) {
      // 同じメモの行がほかの一覧にもあり、どれかが見えていれば動かさない。
      if (firstRow !== undefined && !rows.some((row) => isWithin(row, area))) {
        firstRow.scrollIntoView({ block: "nearest" });
      }
      finishedFor.current = serial;
      return;
    }
    const note = snapshot.notes.find((candidate) => candidate.id === noteId);
    if (note) {
      expandedFor.current = serial;
      homeViewsOf(note, snapshot.notebooks).forEach((view) => setExpanded(viewKey(view), true));
    }
  });
}
