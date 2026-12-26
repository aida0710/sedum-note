// メモが 1 つだけ並ぶ、左の列での置き場所。開いたメモの場所を示すとき（useRevealOpenedNote.ts）に、開く一覧を決める。
// お気に入りとタグの一覧は、同じメモがほかの所にも並ぶので、置き場所に数えない。

import { notebookAndAncestorIds, type NoteView } from "../../core/notes/noteQueries";
import type { LiveNote, LiveNotebook } from "../../core/notes/noteRecords";

// メモの行を見せるために、開いておく一覧。ノートブックに入れたメモなら、親のノートブックも含む。
export function homeViewsOf({ content }: Pick<LiveNote, "content">, notebooks: LiveNotebook[]): NoteView[] {
  if (content.trashedAt !== null) {
    return [{ kind: "trash" }];
  }
  if (content.isTemplate) {
    return [{ kind: "templates" }];
  }
  if (content.notebookId === null) {
    return [{ kind: "unassigned" }];
  }
  const notebooksById = new Map(notebooks.map((notebook) => [notebook.id, notebook]));
  return notebookAndAncestorIds(content.notebookId, notebooksById).map((notebookId) => ({ kind: "notebook", notebookId }));
}
