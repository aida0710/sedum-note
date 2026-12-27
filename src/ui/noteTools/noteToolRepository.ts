// ツールが使う、メモの読み書き。ツールが新しい操作を使うときは、ここに足す（使えるノートブックを絞るときに、
// 絞り忘れた操作が残らないよう、limitToNotebooks が全部を受け持つ）。

import type { NoteRepository } from "../../core/notes/noteRepository";

export type NoteToolRepository = Pick<NoteRepository,
  | "notes" | "note" | "notebooks" | "savedSearches" | "bulkChanges" | "noteVersions" | "readNoteVersionBody" | "downloadNoteVersions" | "readAttachment"
  | "createNote" | "createNoteFromTemplate" | "duplicateNote" | "updateNote" | "setNotePropertyValue" | "mergeNoteInto"
  | "moveNoteToTrash" | "restoreNoteFromTrash" | "removeNotePermanently" | "restoreNoteToVersion" | "captureVersionBeforeChange" | "captureVersionAfterChange"
  | "createNotebook" | "updateNotebook" | "removeNotebook" | "saveNotebookProperty" | "removeNotebookProperty" | "renamePropertyOption"
  | "createSavedSearch" | "removeSavedSearch" | "storeAttachment" | "recordBulkChange" | "undoBulkChange" | "holdChangeNotifications" | "flush"
> & {
  // メモはあるが、使える範囲の外なので見せていないか。範囲を絞っていなければ無い。
  hidesNote?: (noteId: string) => boolean;
};
