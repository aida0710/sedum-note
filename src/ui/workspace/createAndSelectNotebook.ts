// ノートブックを作り、左の列で選ぶ。選んでおくと、続けて作ったメモがその中に入り、作った行の下に並ぶ。
// 左の列の「＋」、ノートブックのメニューの「中にノートブックを追加」、コマンドパレットのどれで作っても同じにする。

import type { NoteRepository } from "../../core/notes/noteRepository";
import { homeViewsOf } from "./noteHomeViews";
import { viewKey, type WorkspaceNavigation } from "./useWorkspaceNavigation";

type NewNotebookInput = {
  repository: NoteRepository;
  navigation: WorkspaceNavigation;
  name: string;
  // 入れ子にするときの、親のノートブック。
  parentId?: string;
};

export async function createAndSelectNotebook({ repository, navigation, name, parentId }: NewNotebookInput): Promise<void> {
  const isFirstNotebook = repository.notebooks().length === 0;
  const notebook = await repository.createNotebook(name, parentId ?? null);
  if (isFirstNotebook && hasUnassignedNotes(repository)) {
    // ノートブックが無い間だけ開いていた「すべてのメモ」が閉じる。そこに並んでいたメモが見えなくならないよう、「未指定」を開く。
    navigation.setExpanded(viewKey({ kind: "unassigned" }), true);
  }
  navigation.selectView({ kind: "notebook", notebookId: notebook.id });
}

function hasUnassignedNotes(repository: NoteRepository): boolean {
  return repository.notes().some((note) => homeViewsOf(note, []).some((view) => view.kind === "unassigned"));
}
