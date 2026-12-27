import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { MAX_BULK_CHANGES } from "./bulkChangeHistory";
import { bodyPlainText } from "./bodyText";
import type { LiveNote } from "./noteRecords";
import { type NoteRepository, RecordNotFoundError } from "./noteRepository";
import { newTestRepository } from "./repositoryFixtures";

const SOURCE = { toolName: "test_tool", changedBy: "mcp" } as const;

function writeBody(note: LiveNote, text: string): void {
  const paragraph = new Y.XmlElement("paragraph");
  paragraph.insert(0, [new Y.XmlText(text)]);
  note.body.delete(0, note.body.length);
  note.body.insert(0, [paragraph]);
}

async function noteWithBody(repository: NoteRepository, title: string, text: string): Promise<LiveNote> {
  const note = await repository.createNote({ title });
  writeBody(note, text);
  await repository.flush();
  return note;
}

const textOf = (repository: NoteRepository, noteId: string) => bodyPlainText(repository.note(noteId)!.body);

describe("まとめて変えたメモを元に戻す", () => {
  it("本文と項目を変えたメモを、全部変える前に戻す", async () => {
    const { repository } = await newTestRepository();
    const notebook = await repository.createNotebook("仕事");
    const first = await noteWithBody(repository, "1", "前の本文1");
    const second = await noteWithBody(repository, "2", "前の本文2");
    const { bulkChangeId } = await repository.recordBulkChange(SOURCE, async (changeNotes) => {
      for (const note of [first, second]) {
        await changeNotes({ noteIds: [note.id], changesBody: true }, async () => {
          writeBody(note, "変えた本文");
          await repository.updateNote(note.id, { notebookId: notebook.id });
          await repository.setNotePropertyValue(note.id, "a".repeat(32), "済み");
        });
      }
    });
    expect(textOf(repository, first.id)).toBe("変えた本文");

    expect(await repository.undoBulkChange(bulkChangeId!, "mcp")).toEqual([{ noteId: first.id, keptFields: [] }, { noteId: second.id, keptFields: [] }]);
    expect([textOf(repository, first.id), textOf(repository, second.id)]).toEqual(["前の本文1", "前の本文2"]);
    expect(repository.note(first.id)!.content).toMatchObject({ notebookId: null, propertyValues: {} });
    expect(await repository.bulkChanges()).toEqual([]);
  });

  it("あとから変えた本文と項目は残し、残した項目の名前を返す", async () => {
    const { repository } = await newTestRepository();
    const note = await noteWithBody(repository, "前の題", "前の本文");
    const { bulkChangeId } = await repository.recordBulkChange(SOURCE, (changeNotes) => changeNotes({ noteIds: [note.id], changesBody: true }, async () => {
      writeBody(note, "変えた本文");
      await repository.updateNote(note.id, { title: "変えた題", bookmarked: true });
    }));
    writeBody(note, "あとで書いた本文");
    await repository.updateNote(note.id, { title: "あとで付けた題" });

    expect(await repository.undoBulkChange(bulkChangeId!, "mcp")).toEqual([{ noteId: note.id, keptFields: ["title", "body"] }]);
    expect(textOf(repository, note.id)).toBe("あとで書いた本文");
    expect(repository.note(note.id)!.content).toMatchObject({ title: "あとで付けた題", bookmarked: false });
  });

  it("何も書いていなかった本文は、空に戻す", async () => {
    const { repository } = await newTestRepository();
    const note = await repository.createNote({ title: "空" });
    const { bulkChangeId } = await repository.recordBulkChange(SOURCE, (changeNotes) =>
      changeNotes({ noteIds: [note.id], changesBody: true }, async () => writeBody(note, "書いた")));
    await repository.undoBulkChange(bulkChangeId!, "mcp");
    expect(textOf(repository, note.id)).toBe("");
  });

  it("移す前のノートブックが消えていれば、今のノートブックに残す", async () => {
    const { repository } = await newTestRepository();
    const [before, after] = [await repository.createNotebook("前"), await repository.createNotebook("後")];
    const note = await repository.createNote({ title: "移す", notebookId: before.id });
    const { bulkChangeId } = await repository.recordBulkChange(SOURCE, (changeNotes) =>
      changeNotes({ noteIds: [note.id], changesBody: false }, () => repository.updateNote(note.id, { notebookId: after.id })));
    await repository.removeNotebook(before.id);
    expect(await repository.undoBulkChange(bulkChangeId!, "mcp")).toEqual([{ noteId: note.id, keptFields: ["notebookId"] }]);
    expect(repository.note(note.id)!.content.notebookId).toBe(after.id);
  });

  it("途中で失敗しても、それまでに変えた分を戻せる", async () => {
    const { repository } = await newTestRepository();
    const note = await repository.createNote({ title: "前" });
    await expect(repository.recordBulkChange(SOURCE, async (changeNotes) => {
      await changeNotes({ noteIds: [note.id], changesBody: false }, () => repository.updateNote(note.id, { title: "後" }));
      throw new Error("途中の失敗");
    })).rejects.toThrow("途中の失敗");
    const [change] = await repository.bulkChanges();
    await repository.undoBulkChange(change!.id, "mcp");
    expect(repository.note(note.id)!.content.title).toBe("前");
  });
});

describe("まとめて変えた記録", () => {
  const renameInBulk = (repository: NoteRepository, note: LiveNote, title: string) => repository.recordBulkChange(SOURCE, (changeNotes) =>
    changeNotes({ noteIds: [note.id], changesBody: false }, () => repository.updateNote(note.id, { title })));

  it("開き直しても残り、新しい順に並び、決めた数を超えた古いものから消える", async () => {
    const { repository, reopen } = await newTestRepository();
    const note = await repository.createNote({ title: "前" });
    for (let index = 0; index <= MAX_BULK_CHANGES; index += 1) {
      await renameInBulk(repository, note, `題${index}`);
    }
    const changes = await (await reopen()).bulkChanges();
    expect(changes).toHaveLength(MAX_BULK_CHANGES);
    expect(changes[0]!.notes[0]!.fields).toEqual([{ field: "title", before: `題${MAX_BULK_CHANGES - 1}`, after: `題${MAX_BULK_CHANGES}` }]);
  });

  it("何も変えなければ残らない", async () => {
    const { repository } = await newTestRepository();
    const note = await repository.createNote({ title: "同じ" });
    expect((await renameInBulk(repository, note, "同じ")).bulkChangeId).toBeNull();
    expect(await repository.bulkChanges()).toEqual([]);
  });

  it("完全に削除したメモの分は消える", async () => {
    const { repository } = await newTestRepository();
    const [kept, removed] = [await repository.createNote({ title: "残す" }), await repository.createNote({ title: "消す" })];
    await repository.recordBulkChange(SOURCE, (changeNotes) => changeNotes({ noteIds: [kept.id, removed.id], changesBody: false }, async () => {
      await repository.moveNoteToTrash(kept.id);
      await repository.moveNoteToTrash(removed.id);
    }));
    await repository.removeNotePermanently(removed.id);
    expect((await repository.bulkChanges())[0]!.notes.map(({ noteId }) => noteId)).toEqual([kept.id]);
  });

  it("戻し終えた記録は、もう戻せない", async () => {
    const { repository } = await newTestRepository();
    const note = await repository.createNote({ title: "前" });
    const { bulkChangeId } = await renameInBulk(repository, note, "後");
    await repository.undoBulkChange(bulkChangeId!, "mcp");
    await expect(repository.undoBulkChange(bulkChangeId!, "mcp")).rejects.toThrow(RecordNotFoundError);
  });
});
