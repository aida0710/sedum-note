// 開いている間に中身が消えたタブを閉じる。メモを完全に削除したとき（この画面・ほかのウィンドウ・ほかのデバイス・
// ゴミ箱の自動の削除）と、データベース表示のノートブックを削除したとき。閉じないと、「無題のメモ」という空のタブが残る。

import { useEffect } from "react";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { tabContentExistsIn } from "./tabContentExists";
import type { WorkspaceNavigation } from "./useWorkspaceNavigation";

export function useDiscardTabsOfRemovedRecords(repository: NoteRepository, navigation: WorkspaceNavigation): void {
  const { discardMissingTabs } = navigation;
  useEffect(() => repository.subscribe(() => discardMissingTabs((tabId) => tabContentExistsIn(repository, tabId))), [repository, discardMissingTabs]);
}
