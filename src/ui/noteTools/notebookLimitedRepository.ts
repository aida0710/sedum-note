// 使えるノートブックを絞った、メモの読み書き。選んだノートブックと、その中のノートブックのメモだけがあるように見せる。
// 範囲の外のメモは、読む操作では無いものとし、変える操作では断る。

import type { BulkChange } from "../../core/notes/bulkChangeHistory";
import { isNotebookWithin } from "../../core/notes/noteQueries";
import type { LiveNote } from "../../core/notes/noteRecords";
import { NoteToolError } from "./noteTool";
import type { NoteToolRepository } from "./noteToolRepository";

const OUTSIDE_MESSAGE = "the user lets this client use only some notebooks (list_notebooks shows them): notes and notebooks must stay inside them, so pass the id of one of them";
const CHOSEN_NOTEBOOK_MESSAGE = "the user chose this notebook for this client, so it cannot be moved or deleted here";

function assertUsable(isUsable: boolean, message = OUTSIDE_MESSAGE): void {
  if (!isUsable) {
    throw new NoteToolError(message);
  }
}

// chosenNotebookIds のうち、もう無いノートブックは数えない。
export function limitToNotebooks(repository: NoteToolRepository, chosenNotebookIds: readonly string[]): NoteToolRepository {
  const usableNotebookIds = (): Set<string> => {
    const notebooks = repository.notebooks();
    return new Set(notebooks.filter(({ id }) => chosenNotebookIds.some((chosenId) => isNotebookWithin(notebooks, id, chosenId))).map(({ id }) => id));
  };
  const isUsableNotebook = (notebookId: string | null | undefined): boolean => typeof notebookId === "string" && usableNotebookIds().has(notebookId);
  const usableNote = (noteId: string): LiveNote | undefined => {
    const note = repository.note(noteId);
    return note && isUsableNotebook(note.content.notebookId) ? note : undefined;
  };
  const assertUsableNote = (noteId: string) => assertUsable(usableNote(noteId) !== undefined);
  const assertUsableNotebook = (notebookId: string | null | undefined) => assertUsable(isUsableNotebook(notebookId));

  // 戻すと範囲の外へ出るメモを含むまとめての変更は、見せない。
  const isUsableBulkChange = ({ notes }: BulkChange): boolean =>
    notes.every(({ noteId, fields }) => usableNote(noteId) !== undefined && fields.every(({ field, before }) => field !== "notebookId" || isUsableNotebook(before as string | null)));
  const bulkChanges = async () => (await repository.bulkChanges()).filter(isUsableBulkChange);
  const savedSearches = () => {
    const usable = usableNotebookIds();
    return repository.savedSearches().filter(({ content }) => content.notebookId !== null && usable.has(content.notebookId));
  };

  return {
    // ── 読む ──
    notes: () => {
      const usable = usableNotebookIds();
      return repository.notes().filter(({ content }) => content.notebookId !== null && usable.has(content.notebookId));
    },
    note: usableNote,
    hidesNote: (noteId) => repository.note(noteId) !== undefined && usableNote(noteId) === undefined,
    notebooks: () => {
      const usable = usableNotebookIds();
      // 範囲の外の親は、無いものとして見せる。
      return repository.notebooks().filter(({ id }) => usable.has(id))
        .map((notebook) => (notebook.content.parentId === null || usable.has(notebook.content.parentId) ? notebook : { ...notebook, content: { ...notebook.content, parentId: null } }));
    },
    savedSearches,
    bulkChanges,
    noteVersions: async (noteId) => (assertUsableNote(noteId), repository.noteVersions(noteId)),
    readNoteVersionBody: async (version, read) => (assertUsableNote(version.noteId), repository.readNoteVersionBody(version, read)),
    downloadNoteVersions: async (noteId) => (assertUsableNote(noteId), repository.downloadNoteVersions(noteId)),
    readAttachment: async (attachmentId) => {
      const usable = usableNotebookIds();
      const isAttachedToUsableNote = repository.notes().some(({ content }) => content.notebookId !== null && usable.has(content.notebookId) && content.attachments.some(({ id }) => id === attachmentId));
      assertUsable(isAttachedToUsableNote);
      return repository.readAttachment(attachmentId);
    },

    // ── メモを変える ──
    createNote: async (initial, origin) => (assertUsableNotebook(initial?.notebookId), repository.createNote(initial, origin)),
    createNoteFromTemplate: async (input) => {
      assertUsableNote(input.templateId);
      assertUsableNotebook(input.changes?.notebookId);
      return repository.createNoteFromTemplate(input);
    },
    duplicateNote: async (noteId, title) => (assertUsableNote(noteId), repository.duplicateNote(noteId, title)),
    updateNote: async (noteId, changes) => {
      assertUsableNote(noteId);
      assertUsable(changes.notebookId === undefined || isUsableNotebook(changes.notebookId));
      return repository.updateNote(noteId, changes);
    },
    setNotePropertyValue: async (noteId, propertyId, value) => (assertUsableNote(noteId), repository.setNotePropertyValue(noteId, propertyId, value)),
    mergeNoteInto: async (targetId, sourceId) => {
      assertUsableNote(targetId);
      assertUsableNote(sourceId);
      return repository.mergeNoteInto(targetId, sourceId);
    },
    moveNoteToTrash: async (noteId) => (assertUsableNote(noteId), repository.moveNoteToTrash(noteId)),
    restoreNoteFromTrash: async (noteId) => (assertUsableNote(noteId), repository.restoreNoteFromTrash(noteId)),
    removeNotePermanently: async (noteId) => (assertUsableNote(noteId), repository.removeNotePermanently(noteId)),
    restoreNoteToVersion: async (input) => (assertUsableNote(input.noteId), repository.restoreNoteToVersion(input)),
    captureVersionBeforeChange: async (noteId) => (assertUsableNote(noteId), repository.captureVersionBeforeChange(noteId)),
    captureVersionAfterChange: async (noteId, changedBy) => (assertUsableNote(noteId), repository.captureVersionAfterChange(noteId, changedBy)),
    storeAttachment: (input) => repository.storeAttachment(input),

    // ── ノートブックと保存した検索を変える ──
    createNotebook: async (name, parentId) => (assertUsableNotebook(parentId), repository.createNotebook(name, parentId)),
    updateNotebook: async (notebookId, changes) => {
      assertUsableNotebook(notebookId);
      if (changes.parentId !== undefined) {
        assertUsable(!chosenNotebookIds.includes(notebookId), CHOSEN_NOTEBOOK_MESSAGE);
        assertUsableNotebook(changes.parentId);
      }
      return repository.updateNotebook(notebookId, changes);
    },
    removeNotebook: async (notebookId) => {
      assertUsableNotebook(notebookId);
      assertUsable(!chosenNotebookIds.includes(notebookId), CHOSEN_NOTEBOOK_MESSAGE);
      return repository.removeNotebook(notebookId);
    },
    saveNotebookProperty: async (notebookId, definition) => (assertUsableNotebook(notebookId), repository.saveNotebookProperty(notebookId, definition)),
    removeNotebookProperty: async (notebookId, propertyId) => (assertUsableNotebook(notebookId), repository.removeNotebookProperty(notebookId, propertyId)),
    renamePropertyOption: async (input) => (assertUsableNotebook(input.notebookId), repository.renamePropertyOption(input)),
    createSavedSearch: async (search) => (assertUsableNotebook(search.notebookId), repository.createSavedSearch(search)),
    removeSavedSearch: async (id) => (assertUsable(savedSearches().some((search) => search.id === id)), repository.removeSavedSearch(id)),

    // ── まとめて変える ──
    recordBulkChange: (change, work) => repository.recordBulkChange(change, work),
    undoBulkChange: async (id, changedBy) => {
      assertUsable((await bulkChanges()).some((change) => change.id === id));
      return repository.undoBulkChange(id, changedBy);
    },
    holdChangeNotifications: (work) => repository.holdChangeNotifications(work),
    flush: () => repository.flush(),
  };
}
