// メモの整理のツール（複製・結合・期限・プロパティ・リンク・まとめての変更・ノートブック・タグ・保存した検索・バックアップ）の試験。

import { describe, expect, it, vi } from "vitest";
import { dueTimeOf } from "../../core/notes/dueTimes";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { bodyJsonOf } from "../noteTools/documentJson";
import { findPatternMatches, type PatternSearch } from "../noteTools/patternMatches";
import { toolsOfClient, toolsOver, writeBlocks } from "./mcpToolFixtures";

const MISSING_ID = "0".repeat(32);

type NoteResult = { noteId: string; title: string };
const titlesOf = (notes: NoteResult[]) => notes.map(({ title }) => title);

describe("MCP の create_note での写し", () => {
  it("メモを写すと、Markdown で書けない書式も含めた同じ本文のメモを、同じノートブックに作る", async () => {
    const { repository, run } = await toolsOver();
    const { notebookId } = await run("create_notebook", { name: "仕事" });
    const { noteId } = await run("create_note", { title: "元", notebookId });
    const body = repository.note(noteId)!.body;
    body.delete(0, body.length);
    writeBlocks(body, [{ type: "paragraph", content: [{ type: "text", text: "赤い字", marks: [{ type: "textColor", attrs: { color: "red" } }] }] }]);
    const copy = await run("create_note", { copyFromNoteId: noteId });
    expect(copy).toMatchObject({ title: "Copy of 元", notebookId });
    expect(bodyJsonOf(repository.note(copy.noteId)!.body)).toEqual(bodyJsonOf(body));
    expect(await run("create_note", { copyFromNoteId: noteId, title: "別の題", notebookId: null })).toMatchObject({ title: "別の題", notebookId: null });
  });

  it("テンプレートを写すと、変数を今の日時と題に置き換えた、ふつうのメモを作る", async () => {
    const { run } = await toolsOver();
    const { noteId: templateId } = await run("create_note", { title: "日報", markdown: "題は@title、日付は@date" });
    await run("update_note", { noteId: templateId, isTemplate: true });
    expect(titlesOf((await run("search_notes", { isTemplate: true })).notes)).toEqual(["日報"]);
    const created = await run("create_note", { copyFromNoteId: templateId, title: "今日の日報" });
    expect(created).toMatchObject({ title: "今日の日報", isTemplate: false });
    expect((await run("get_note", { noteId: created.noteId })).markdown).toBe(`題は今日の日報、日付は${dueTimeOf(new Date()).slice(0, 10)}`);
  });

  it("題も写す元も無い呼び出しと、本文と写す元の両方がある呼び出しは断る", async () => {
    const { repository, run } = await toolsOver();
    await expect(run("create_note", { markdown: "本文" })).rejects.toThrow("title is required");
    const { noteId } = await run("create_note", { title: "元" });
    await expect(run("create_note", { copyFromNoteId: noteId, markdown: "本文" })).rejects.toThrow("either markdown or copyFromNoteId");
    expect(repository.notes()).toHaveLength(1);
  });
});

describe("MCP の期限とプロパティ", () => {
  async function notebookWithProperties() {
    const over = await toolsOver();
    const { run } = over;
    const { notebookId } = await run("create_notebook", { name: "案件" });
    await run("set_notebook_property", { notebookId, name: "状態", type: "select", options: ["未着手", "進行中"] });
    await run("set_notebook_property", { notebookId, name: "金額", type: "number" });
    await run("set_notebook_property", { notebookId, name: "納期", type: "date" });
    const { noteId } = await run("create_note", { title: "見積もり", notebookId });
    return { ...over, notebookId, noteId };
  }

  it("プロパティを名前で指して値を入れ、読んだメモと検索の結果に出し、null で外せる", async () => {
    const { run, noteId } = await notebookWithProperties();
    await run("update_note", { noteId, properties: [{ name: "状態", value: "進行中" }, { name: "金額", value: 1200 }, { name: "納期", value: "2027-01-31" }] });
    const values = [{ name: "状態", value: "進行中" }, { name: "金額", value: 1200 }, { name: "納期", value: "2027-01-31" }];
    expect((await run("get_note", { noteId })).properties).toEqual(values);
    expect((await run("search_notes", { query: "見積もり" })).notes[0].properties).toEqual(values);
    expect((await run("update_note", { noteId, properties: [{ name: "金額", value: null }] })).properties).toEqual([values[0], values[2]]);
  });

  it("無いプロパティと、種類に合わない値は、使える名前や値を伝えて断り、何も変えない", async () => {
    const { run, noteId } = await notebookWithProperties();
    const setting = (name: string, value: unknown) => run("update_note", { noteId, title: "変えた題", properties: [{ name, value }] });
    await expect(setting("担当", "田中")).rejects.toThrow('there is no property named "担当" in the notebook; it has "状態", "金額", "納期"');
    await expect(setting("状態", "済み")).rejects.toThrow('takes one of "未着手", "進行中"');
    await expect(setting("金額", "たくさん")).rejects.toThrow("takes a number");
    await expect(setting("納期", "2027-02-30")).rejects.toThrow("takes a date");
    expect(await run("get_note", { noteId })).toMatchObject({ title: "見積もり", properties: [] });
  });

  it("ノートブックも一緒に移すと、移した先のノートブックのプロパティに書く", async () => {
    const { run, notebookId } = await notebookWithProperties();
    const { noteId } = await run("create_note", { title: "あとで入れる" });
    expect(await run("update_note", { noteId, notebookId, properties: [{ name: "状態", value: "未着手" }] })).toMatchObject({ notebookId, properties: [{ name: "状態", value: "未着手" }] });
  });

  it("選択肢の名前を変えると、その値のメモも新しい名前になる", async () => {
    const { run, notebookId, noteId } = await notebookWithProperties();
    await run("update_note", { noteId, properties: [{ name: "状態", value: "進行中" }] });
    const { properties } = await run("set_notebook_property", { notebookId, property: "状態", renameOption: { from: "進行中", to: "作業中" } });
    expect(properties[0]).toMatchObject({ name: "状態", options: ["未着手", "作業中"] });
    expect((await run("get_note", { noteId })).properties).toEqual([{ name: "状態", value: "作業中" }]);
    await run("delete_notebook_property", { notebookId, property: "状態" });
    expect((await run("list_notebooks")).notebooks[0].properties.map(({ name }: { name: string }) => name)).toEqual(["金額", "納期"]);
    expect((await run("get_note", { noteId })).properties).toEqual([]);
  });

  it("期限を付けると、チェックリストの項目の期限と一緒に、早い順に一覧に出る", async () => {
    const { run } = await toolsOver();
    const { noteId: early } = await run("create_note", { title: "早い" });
    expect((await run("update_note", { noteId: early, dueAt: "2001-02-03" })).dueAt).toBe("2001-02-03T09:00");
    const { noteId: late } = await run("create_note", { title: "遅い", markdown: "- [ ] 電話する 📅 2999-01-02 18:00\n- [x] 済んだ 📅 2001-01-01 10:00" });
    expect((await run("list_due_items")).items).toEqual([
      { noteId: early, title: "早い", dueAt: "2001-02-03T09:00", status: "overdue" },
      { noteId: late, title: "遅い", dueAt: "2999-01-02T18:00", status: "upcoming", task: "電話する" },
    ]);
    expect((await run("list_due_items", { status: "done" })).items).toMatchObject([{ task: "済んだ" }]);
    expect((await run("list_due_items", { dueFrom: "2999-01-02", dueUntil: "2999-01-03" })).items).toHaveLength(1);
    expect((await run("update_note", { noteId: early, dueAt: null })).dueAt).toBeNull();
    await expect(run("update_note", { noteId: early, dueAt: "2001-02-30T10:00" })).rejects.toThrow("real date and time");
  });
});

describe("MCP の list_note_links", () => {
  it("メモのリンクとバックリンクを返し、無いメモとゴミ箱のメモへのリンクだけにも絞り込める", async () => {
    const { repository, run } = await toolsOver();
    const { noteId: target } = await run("create_note", { title: "先" });
    const { noteId: trashed } = await run("create_note", { title: "捨てた先" });
    const { noteId: source } = await run("create_note", { title: "元" });
    writeBlocks(repository.note(source)!.body, [{ type: "paragraph", content: [target, trashed, MISSING_ID].map((noteId) => ({ type: "noteLink", attrs: { noteId } })) }]);
    await run("move_notes_to_trash", { noteIds: [trashed] });
    const link = (toNoteId: string, toTitle: string | null, state: string) => ({ fromNoteId: source, fromTitle: "元", toNoteId, toTitle, target: state });
    expect((await run("list_note_links", { noteId: target })).links).toEqual([link(target, "先", "ok")]);
    expect((await run("list_note_links", { brokenOnly: true })).links).toEqual([link(trashed, "捨てた先", "inTrash"), link(MISSING_ID, null, "missing")]);
    expect(await run("list_note_links", { limit: 2 })).toMatchObject({ totalCount: 3, nextOffset: 2 });
  });
});

describe("MCP でたくさんのメモを 1 回で変える", () => {
  async function threeNotes() {
    const over = await toolsOver();
    const noteIds: string[] = [];
    for (const title of ["1", "2", "3"]) {
      noteIds.push((await over.run("create_note", { title, markdown: `本文${title}` })).noteId);
    }
    return { ...over, noteIds };
  }

  it("メモごとに別の題へ変え、同じノートブックへ移し、まとめて元に戻せる", async () => {
    const { run, noteIds } = await threeNotes();
    const { notebookId } = await run("create_notebook", { name: "まとめ" });
    const { bulkChangeId, notes } = await run("update_notes", { updates: noteIds.map((noteId, index) => ({ noteId, title: `新${index}`, notebookId })) });
    expect(notes).toMatchObject([{ title: "新0", notebookId }, { title: "新1", notebookId }, { title: "新2", notebookId }]);
    await run("update_note", { noteId: noteIds[2], title: "あとで変えた題" });
    expect(await run("undo_bulk_change", { bulkChangeId })).toEqual({ undoneNoteCount: 2, keptNotes: [{ noteId: noteIds[2], title: "あとで変えた題", changedSince: ["title"] }] });
    expect(titlesOf((await run("search_notes", { notebookId: null, sortOrder: "title" })).notes)).toEqual(["1", "2", "あとで変えた題"]);
    await expect(run("undo_bulk_change", { bulkChangeId })).rejects.toThrow("there is no bulk change with that id");
  });

  it("1 件でも正しくない変更があれば、どのメモも変えない", async () => {
    const { run, noteIds } = await threeNotes();
    await expect(run("update_notes", { updates: [{ noteId: noteIds[0], title: "変えた" }, { noteId: noteIds[1], dueAt: "いつか" }] })).rejects.toThrow("dueAt must be");
    await expect(run("update_notes", { updates: [{ noteId: noteIds[0], title: "a" }, { noteId: noteIds[0], title: "b" }] })).rejects.toThrow("more than once");
    await expect(run("move_notes_to_trash", { noteIds: [noteIds[0], MISSING_ID] })).rejects.toThrow(`there is no note with the id ${MISSING_ID}`);
    expect(titlesOf((await run("search_notes", { sortOrder: "title" })).notes)).toEqual(["1", "2", "3"]);
  });

  it("結合すると、ほかのメモの本文を題の見出しの下に足してゴミ箱に移し、まとめて元に戻せる", async () => {
    const { run, noteIds: [target, ...sourceNoteIds] } = await threeNotes();
    const { bulkChangeId } = await run("merge_notes", { noteId: target, sourceNoteIds });
    expect((await run("get_note", { noteId: target })).markdown).toBe("本文1\n\n## 2\n\n本文2\n\n## 3\n\n本文3");
    expect((await run("search_notes", { inTrash: true })).totalCount).toBe(2);
    expect((await run("list_bulk_changes")).bulkChanges).toMatchObject([{ bulkChangeId, tool: "merge_notes", changedBy: "mcp", noteCount: 3 }]);
    await run("undo_bulk_change", { bulkChangeId });
    expect((await run("get_note", { noteId: target })).markdown).toBe("本文1");
    expect((await run("search_notes", { inTrash: true })).totalCount).toBe(0);
    await expect(run("merge_notes", { noteId: target, sourceNoteIds: [target] })).rejects.toThrow("into itself");
  });

  it("まとめて置き換えた本文を、書式ごと元に戻せる", async () => {
    const { run } = await toolsOver();
    const markdown = "**旧社名**の件\n\n| 旧社名 | 値 |\n| --- | --- |\n| a | 旧社名 |";
    const { noteId } = await run("create_note", { title: "表", markdown });
    const before = (await run("get_note", { noteId })).markdown;
    const { bulkChangeId } = await run("replace_text_in_notes", { oldText: "旧社名", newText: "新社名" });
    expect((await run("get_note", { noteId })).markdown).toBe(before.replaceAll("旧社名", "新社名"));
    await run("undo_bulk_change", { bulkChangeId });
    expect((await run("get_note", { noteId })).markdown).toBe(before);
  });
});

describe("MCP の update_notebook", () => {
  it("名前・場所・色・アイコン・データベース表示を変え、自分の中へは移さない", async () => {
    const { run } = await toolsOver();
    const { notebookId: parent } = await run("create_notebook", { name: "親" });
    const { notebookId } = await run("create_notebook", { name: "子" });
    await run("set_notebook_property", { notebookId, name: "状態", type: "select", options: ["済み"] });
    const { properties: [{ propertyId }] } = (await run("list_notebooks")).notebooks.find(({ name }: { name: string }) => name === "子");
    expect(await run("update_notebook", {
      notebookId, name: "新しい子", parentNotebookId: parent, color: "red", icon: "star", view: { layout: "board", groupBy: "状態", sortBy: "title", sortDirection: "ascending" },
    })).toMatchObject({ name: "新しい子", parentNotebookId: parent, color: "red", icon: "star", view: { layout: "board", groupBy: propertyId, sortBy: "title", sortDirection: "ascending" } });
    await expect(run("update_notebook", { notebookId: parent, parentNotebookId: notebookId })).rejects.toThrow("into itself");
    await expect(run("update_notebook", { notebookId, color: "gold" })).rejects.toThrow("color must be one of");
    const moved = await run("update_notebook", { notebookId, parentNotebookId: null, color: null });
    expect(moved.parentNotebookId).toBeNull();
    expect(moved).not.toHaveProperty("color");
  });
});

describe("MCP の rename_tag", () => {
  it("そのタグだけを、脚注の中も含めて全部のメモで変える。もうあるタグの名前にすると 1 つになる", async () => {
    const { repository, run } = await toolsOver();
    const { noteId: first } = await run("create_note", { title: "1", markdown: "#仕事 と #仕事/会議 と #仕事場 と foo#仕事" });
    const { noteId: second } = await run("create_note", { title: "2", markdown: "#work" });
    const { noteId: third } = await run("create_note", { title: "3" });
    writeBlocks(repository.note(third)!.body, [{ type: "paragraph", content: [{ type: "text", text: "印" }, { type: "footnoteReference", attrs: { text: "脚注の #仕事" } }] }]);
    await repository.createSavedSearch({ name: "仕事の検索", searchText: "", notebookId: null, tag: "仕事" });
    expect(await run("rename_tag", { tag: "#仕事", newTag: "work", dryRun: true })).toMatchObject({ dryRun: true, noteCount: 2, replacementCount: 2 });
    const { bulkChangeId, warnings } = await run("rename_tag", { tag: "仕事", newTag: "work" });
    expect(warnings).toEqual([expect.stringContaining('the saved search "仕事の検索"')]);
    expect((await run("get_note", { noteId: first, format: "text" })).text).toBe("#work と #仕事/会議 と #仕事場 と foo#仕事");
    expect((await run("list_tags")).tags).toContainEqual({ tag: "work", count: 3 });
    await run("undo_bulk_change", { bulkChangeId });
    expect(titlesOf((await run("search_notes", { tag: "work" })).notes)).toEqual(["2"]);
    expect((await run("get_note", { noteId: second, format: "text" })).text).toBe("#work");
  });

  it("使っていないタグと、タグにならない名前は断る", async () => {
    const { run } = await toolsOver();
    await run("create_note", { title: "1", markdown: "#仕事" });
    await expect(run("rename_tag", { tag: "旅行", newTag: "travel" })).rejects.toThrow("no note has the tag #旅行");
    await expect(run("rename_tag", { tag: "仕事", newTag: "my work" })).rejects.toThrow("newTag must be a tag");
  });
});

describe("MCP の保存した検索", () => {
  it("作ると一覧に出て、削除すると消える", async () => {
    const { run } = await toolsOver();
    const { savedSearchId } = await run("create_saved_search", { name: "未払い", query: "請求書", tag: "#仕事" });
    expect((await run("list_saved_searches")).savedSearches).toEqual([{ savedSearchId, name: "未払い", query: "請求書", notebookId: null, tag: "仕事" }]);
    await run("delete_saved_search", { savedSearchId });
    expect((await run("list_saved_searches")).savedSearches).toEqual([]);
    await expect(run("create_saved_search", { name: "空" })).rejects.toThrow("pass a query, a notebookId or a tag");
  });
});

describe("MCP の search_notes の正規表現", () => {
  // Node には Worker が無いので、同じ処理をそのまま動かすもので代える。別のスレッドで動くことは e2e で見る。
  class DirectWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage(search: PatternSearch) {
      this.onmessage?.({ data: findPatternMatches(search) });
    }
    terminate() {}
  }

  it("題か本文が当たるメモを、ほかの条件と重ねて返し、当たった所を抜き書きする", async () => {
    vi.stubGlobal("Worker", DirectWorker);
    const { run } = await toolsOver();
    await run("create_note", { title: "電話帳", markdown: `${"前置き。".repeat(50)}\n\n電話は 03-1234-5678 まで #連絡` });
    await run("create_note", { title: "請求 INV-2026", markdown: "本文" });
    await run("create_note", { title: "ほか", markdown: "1234-5678 #連絡" });
    const found = await run("search_notes", { pattern: "\\d{2}-\\d{4}-\\d{4}", tag: "連絡" });
    expect(titlesOf(found.notes)).toEqual(["電話帳"]);
    expect(found.notes[0].excerpt).toContain("03-1234-5678");
    expect(titlesOf((await run("search_notes", { pattern: "^請求 inv-\\d+$" })).notes)).toEqual(["請求 INV-2026"]);
    expect((await run("search_notes", { pattern: "^請求 inv-\\d+$", caseSensitive: true })).totalCount).toBe(0);
    await expect(run("search_notes", { pattern: "(" })).rejects.toThrow("pattern is not a regular expression");
    vi.unstubAllGlobals();
  });
});

describe("MCP のメモの履歴", () => {
  it("版の一覧、版の中身と今の本文との差を返し、その版に戻せる", async () => {
    const { repository, run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "記録", markdown: "一行目" });
    await run("append_to_note", { noteId, markdown: "二行目" });
    const { versions } = await run("get_note_history", { noteId });
    expect(versions).toMatchObject([{ writtenBy: "mcp", reason: "edit" }, { writtenBy: "user", title: "記録", characterCount: 3 }]);
    const { versionId } = versions[1];
    expect(await run("get_note_history", { noteId, versionId })).toMatchObject({ markdown: "一行目", restoring: { changed: true, changes: [{ before: "二行目", after: "" }] } });
    await run("restore_note_version", { noteId, versionId });
    expect((await run("get_note", { noteId })).markdown).toBe("一行目");
    expect((await repository.noteVersions(noteId)).map(({ reason }) => reason)).toContain("restore");
    await expect(run("get_note_history", { noteId, versionId: MISSING_ID })).rejects.toThrow("no version with that id");
  });
});

describe("MCP のバックアップのツール", () => {
  it("利用者が保存をやめたら、保存していないことを返す", async () => {
    const { repository } = await newTestRepository();
    const { run } = toolsOfClient({ repository, saveBackup: async () => ({ isSaved: false, noteCount: 3, missingAttachmentCount: 1 }) });
    expect(await run("create_backup")).toEqual({ saved: false, noteCount: 3, missingAttachmentCount: 1 });
  });
});
