// サイドバーのメニューの「ノートブックへ移動」で開く、移動先を選ぶダイアログ。1 件でも、選んだ何件でも移せる。移したあとは、
// ドラッグしたときと同じく、選択を外して、取り消せる知らせを出す。

import type { NoteRepository } from "../../core/notes/noteRepository";
import { NotebookPickerDialog } from "../shared/NotebookPickerDialog";
import { moveNotesToView } from "./moveNotesToView";
import { resetNoteSelection } from "./noteSelection";
import { useMovedNotesToast } from "./useMovedNotesToast";

type MoveNotesDialogProps = {
  noteIds: string[];
  repository: NoteRepository;
  onClose: () => void;
};

export function MoveNotesDialog({ noteIds, repository, onClose }: MoveNotesDialogProps) {
  const showMovedNotesToast = useMovedNotesToast(repository);
  const notebookIdOf = (noteId: string) => repository.note(noteId)?.content.notebookId;
  const [firstNotebookId, ...otherNotebookIds] = new Set(noteIds.map(notebookIdOf));
  const moveTo = async (notebookId: string | null) => {
    resetNoteSelection();
    // もう移動先に入っているメモは動かさない（知らせの件数にも入れない）。
    const noteIdsToMove = noteIds.filter((noteId) => notebookIdOf(noteId) !== notebookId);
    const moved = await moveNotesToView(repository, noteIdsToMove, notebookId === null ? { kind: "unassigned" } : { kind: "notebook", notebookId });
    if (moved !== null) {
      showMovedNotesToast(moved);
    }
  };
  return (
    <NotebookPickerDialog notebooks={repository.notebooks()} currentNotebookId={otherNotebookIds.length === 0 ? firstNotebookId : undefined}
      repository={repository} onPick={(notebookId) => void moveTo(notebookId)} onClose={onClose} />
  );
}
