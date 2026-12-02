import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { newTestRepository } from "./repositoryFixtures";

// ロックの前・画面を離れる前は flush を待つ。flush が返ったら、それまでに始めた書き込みは全部手元に残っていなければならない
// （ロックのあとに読み込み直すと、書き終えていない分は失われる）。
describe("保存を待つ（flush）", () => {
  it("完全に削除している途中で flush を待つと、開き直しても削除したメモは戻らない", async () => {
    const { repository, reopen } = await newTestRepository();
    const note = await repository.createNote({ title: "消すメモ" });
    await repository.moveNoteToTrash(note.id);
    await repository.flush();

    const removing = repository.removeNotePermanently(note.id);
    await repository.flush();

    expect((await reopen()).note(note.id)).toBeUndefined();
    await removing;
  });
});

describe("保存している途中の完全な削除", () => {
  // 保存は、手元の記録を読む・暗号化する、の間に何度か待つ。そのどこで削除が来ても、削除したメモは戻らない。
  it.each([0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20])("ゴミ箱へ移した保存が %i 回待ったところで完全に削除しても、メモは一覧に戻らない", async (awaitedTurns) => {
    const { repository } = await newTestRepository();
    const note = await repository.createNote({ title: "消すメモ" });
    await repository.flush();
    await repository.moveNoteToTrash(note.id);

    const saving = repository.flush();
    for (let turn = 0; turn < awaitedTurns; turn += 1) {
      await Promise.resolve();
    }
    await repository.removeNotePermanently(note.id);
    await saving;

    expect(repository.note(note.id)).toBeUndefined();
  });
});
