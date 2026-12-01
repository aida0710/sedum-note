// タブの中身（メモか、データベース表示のノートブック）が今もあるかを確かめる。完全に削除したものは、タブの並びから捨てる
//（残した並びを戻すときと、開いている間に消えたとき）。

import type { NoteRepository } from "../../core/notes/noteRepository";
import { GRAPH_TAB, notebookIdOfDatabaseTab, REMINDERS_TAB, SETTINGS_TAB } from "./useWorkspaceNavigation";

const TABS_WITHOUT_RECORD: readonly string[] = [SETTINGS_TAB, GRAPH_TAB, REMINDERS_TAB];

export function tabContentExistsIn(repository: NoteRepository, tabId: string): boolean {
  if (TABS_WITHOUT_RECORD.includes(tabId)) {
    return true;
  }
  const databaseNotebookId = notebookIdOfDatabaseTab(tabId);
  return databaseNotebookId === null ? repository.note(tabId) !== undefined : notebookExistsIn(repository, databaseNotebookId);
}

export function notebookExistsIn(repository: NoteRepository, notebookId: string): boolean {
  return repository.notebooks().some((notebook) => notebook.id === notebookId);
}
