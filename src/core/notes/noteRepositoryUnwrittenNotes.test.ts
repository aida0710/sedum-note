import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { appendParagraph } from "./bodyFixtures";
import { NOTE_LINK_NODE } from "./bodyText";
import type { LiveNote } from "./noteRecords";
import type { NoteRepository } from "./noteRepository";
import { newTestRepository } from "./repositoryFixtures";

describe("何も書いていないメモを残さない", () => {
  it("題も付けずに作ったままのメモは、ノートブックやお気に入りの中に作ったものでも完全に削除する", async () => {
    const { repository, reopen } = await newTestRepository();
    const notebook = await repository.createNotebook("旅行");
    const note = await repository.createNote({ notebookId: notebook.id, bookmarked: true });
    await repository.discardNoteIfUnwritten(note.id);
    expect(repository.notes()).toEqual([]);
    expect((await reopen()).notes()).toEqual([]);
  });

  const changes: Array<[string, (repository: NoteRepository, note: LiveNote) => Promise<unknown> | void]> = [
    ["題を付けた", (repository, note) => repository.updateNote(note.id, { title: "買い物" })],
    ["本文を書いた", (_repository, note) => appendParagraph(note.body, "牛乳")],
    ["本文に文字の無いもの（区切り線など）だけを入れた", (_repository, note) => note.body.insert(0, [new Y.XmlElement("horizontalRule")])],
    ["期限を付けた", (repository, note) => repository.updateNote(note.id, { dueAt: "2026-12-31T09:00" })],
    ["ピン留めした", (repository, note) => repository.updateNote(note.id, { pinned: true })],
    ["ほかのメモからリンクした", async (repository, note) => {
      const link = new Y.XmlElement(NOTE_LINK_NODE);
      link.setAttribute("noteId", note.id);
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [link]);
      (await repository.createNote({ title: "リンク元" })).body.insert(0, [paragraph]);
    }],
  ];
  it.each(changes)("%sメモは残す", async (_change, changeNote) => {
    const { repository } = await newTestRepository();
    const note = await repository.createNote();
    await changeNote(repository, note);
    await repository.discardNoteIfUnwritten(note.id);
    expect(repository.note(note.id)).toBeDefined();
  });

  it("前に開いたときに作ったメモは、題も本文も無くても残す", async () => {
    const { repository, reopen } = await newTestRepository();
    const note = await repository.createNote();
    const reopened = await reopen();
    await reopened.discardNoteIfUnwritten(note.id);
    expect(reopened.note(note.id)).toBeDefined();
  });
});
