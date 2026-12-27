// メモをまとめて別の一覧（ノートブック・未指定・お気に入りなど）へ動かす。サイドバーでのドラッグと、メニューの
// 「ノートブックへ移動」で使う。ゴミ箱へ入れるのは useTrashWithUndo。

import type { NoteView } from "../../core/notes/noteQueries";
import type { LiveNote } from "../../core/notes/noteRecords";
import type { NoteRepository } from "../../core/notes/noteRepository";

// ゴミ箱のほかの一覧。動かすと、メモの項目（ノートブック、お気に入り、テンプレート）が変わる。
export type NoteMoveDestination = Exclude<NoteView, { kind: "trash" }>;

// 動かしたメモ。知らせと「元に戻す」に使う。
export type MovedNotes = {
  noteIds: string[];
  destination: NoteMoveDestination;
  // 動かす前の状態に戻す。
  undo: () => Promise<void>;
};

// もう無いメモは飛ばす。動かしたメモが無ければ null。
export async function moveNotesToView(repository: NoteRepository, noteIds: string[], destination: NoteMoveDestination): Promise<MovedNotes | null> {
  const undoSteps: (() => Promise<void>)[] = [];
  // 動かし終えてから 1 回だけサイドバーへ知らせる（1 件ごとだと、件数の 2 乗の時間がかかる）。
  await repository.holdChangeNotifications(async () => {
    for (const noteId of noteIds) {
      const note = repository.note(noteId);
      if (note) {
        const before = movedFieldsOf(note);
        await moveNoteToView(repository, note.id, destination);
        undoSteps.push(() => repository.updateNote(noteId, before));
      }
    }
  });
  if (undoSteps.length === 0) {
    return null;
  }
  return {
    noteIds, destination,
    undo: () => repository.holdChangeNotifications(async () => {
      for (const undoStep of undoSteps) {
        await undoStep();
      }
    }),
  };
}

// moveNoteToView が変える項目。「元に戻す」で、動かす前の値に戻す。
function movedFieldsOf({ content }: LiveNote): Pick<LiveNote["content"], "trashedAt" | "notebookId" | "bookmarked" | "isTemplate" | "pinned"> {
  return { trashedAt: content.trashedAt, notebookId: content.notebookId, bookmarked: content.bookmarked, isTemplate: content.isTemplate, pinned: content.pinned };
}

async function moveNoteToView(repository: NoteRepository, noteId: string, view: NoteMoveDestination): Promise<void> {
  switch (view.kind) {
    // メモは 1 つのノートブックにだけ入るので、ノートブックと「未指定」へは、元のノートブックから移す。
    case "notebook":
      await repository.updateNote(noteId, { trashedAt: null, notebookId: view.notebookId });
      break;
    case "unassigned":
      await repository.updateNote(noteId, { trashedAt: null, notebookId: null });
      break;
    case "all":
      await repository.updateNote(noteId, { trashedAt: null });
      break;
    case "bookmarked":
      await repository.updateNote(noteId, { trashedAt: null, bookmarked: true });
      break;
    case "templates":
      await repository.updateNote(noteId, { trashedAt: null, isTemplate: true, pinned: false });
      break;
    case "tag":
      break;
  }
}
