// 作っただけで何も書かずにタブを閉じたメモ（スマホでは、一覧へ戻ったメモ）を残さない。残すと、一覧に「無題のメモ」がたまっていく。
// タブを切り替えただけでは消さない。何も書いていないかは、記録の側で確かめる（NoteRepository.discardNoteIfUnwritten）。

import { useEffect, useRef } from "react";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { wasOpenedInNewWindow } from "../platform/noteWindows";
import type { WorkspaceNavigation } from "./useWorkspaceNavigation";

export function useDiscardUnwrittenNotes(repository: NoteRepository, navigation: WorkspaceNavigation): void {
  const { openTabs, splitNoteId } = navigation;
  const previousOpenTabs = useRef(openTabs);
  useEffect(() => {
    const closedTabs = previousOpenTabs.current.filter((tabId) => !openTabs.includes(tabId));
    previousOpenTabs.current = openTabs;
    // 右に並べているメモと、別のウィンドウで開いたメモは、そちらでこれから書くことがある。
    closedTabs
      .filter((tabId) => tabId !== splitNoteId && !wasOpenedInNewWindow(tabId))
      .forEach((tabId) => void repository.discardNoteIfUnwritten(tabId));
  }, [openTabs, splitNoteId, repository]);
}
