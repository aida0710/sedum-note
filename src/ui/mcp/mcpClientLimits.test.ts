import { describe, expect, it } from "vitest";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import type { AiToolPermissions } from "../../core/vault/aiSettings";
import type { McpClient } from "../../core/vault/mcpSettings";
import { translate } from "../i18n/translate";
import { limitToNotebooks } from "../noteTools/notebookLimitedRepository";
import { createMcpNoteResources } from "./mcpNoteResources";
import { type McpApprovalAnswer, type McpCallReport, serverInstructionsFor } from "./mcpNoteTools";
import { testClient, toolsOfClient } from "./mcpToolFixtures";

const PERMISSIONS: AiToolPermissions = { read: "allow", edit: "allow", trash: "allow", permanentDelete: "allow" };

// 「仕事」と、その中の「議事録」、範囲の外の「私用」に、メモを 1 件ずつ置く。
async function notesInNotebooks() {
  const { repository } = await newTestRepository();
  const work = await repository.createNotebook("仕事");
  const minutes = await repository.createNotebook("議事録", work.id);
  const home = await repository.createNotebook("私用");
  const { run } = toolsOfClient({ repository });
  const createNote = async (title: string, notebookId: string | null, markdown: string): Promise<string> => (await run("create_note", { title, notebookId, markdown })).noteId;
  const hiddenId = await createNote("家計", home.id, "口座の残高");
  const unassignedId = await createNote("未整理", null, "思いつき");
  const workId = await createNote("計画", work.id, `[家計](sedum-note://note/${hiddenId}) を見る`);
  const minutesId = await createNote("定例", minutes.id, "決定事項");
  return { repository, work, minutes, home, hiddenId, unassignedId, workId, minutesId };
}

const limitedTo = (repository: NoteRepository, notebookId: string, settings: Partial<McpClient> = {}) =>
  toolsOfClient({ repository, settings: { notebookIds: [notebookId], permissions: PERMISSIONS, ...settings } });

const titlesOf = ({ notes }: { notes: Array<{ title: string }> }) => notes.map(({ title }) => title).sort();

describe("使えるノートブックを絞ったクライアント", () => {
  it("選んだノートブックと、その中のメモだけが見える", async () => {
    const { repository, work, hiddenId, unassignedId, minutesId } = await notesInNotebooks();
    const { run } = limitedTo(repository, work.id);
    expect(titlesOf(await run("search_notes"))).toEqual(["定例", "計画"].sort());
    expect((await run("list_notebooks")).notebooks).toMatchObject([{ name: "仕事", children: [{ name: "議事録" }] }]);
    expect((await run("get_note", { noteId: minutesId })).markdown).toContain("決定事項");
    for (const noteId of [hiddenId, unassignedId]) {
      await expect(run("get_note", { noteId })).rejects.toThrow("there is no note with that id");
    }
  });

  it("中のノートブックだけを選ぶと、親を出さずに一番上に並べる", async () => {
    const { repository, minutes } = await notesInNotebooks();
    const { notebooks } = await limitedTo(repository, minutes.id).run("list_notebooks");
    expect(notebooks).toMatchObject([{ name: "議事録" }]);
  });

  it("範囲の外へは、作ることも移すこともできない", async () => {
    const { repository, work, home, workId } = await notesInNotebooks();
    const { run, toolNames } = limitedTo(repository, work.id);
    await expect(run("create_note", { title: "外のメモ" })).rejects.toThrow("only some notebooks");
    await expect(run("create_note", { title: "外のメモ", notebookId: home.id })).rejects.toThrow("there is no notebook");
    await expect(run("update_note", { noteId: workId, notebookId: null })).rejects.toThrow("only some notebooks");
    await expect(run("create_notebook", { name: "外のノートブック" })).rejects.toThrow("only some notebooks");
    await expect(run("delete_notebook", { notebookId: work.id })).rejects.toThrow("cannot be moved or deleted");
    expect(toolNames.filter((name) => ["import_notes", "create_backup"].includes(name))).toEqual([]);
    expect(repository.notes()).toHaveLength(4);
    expect(repository.note(workId)?.content.notebookId).toBe(work.id);
  });

  it("範囲の外のメモへのリンクは、題を出さず、書き戻してもつながったまま残る", async () => {
    const { repository, work, workId, hiddenId } = await notesInNotebooks();
    const { run } = limitedTo(repository, work.id);
    const { markdown, bodyRevision } = await run("get_note", { noteId: workId });
    expect(markdown).toContain("hidden note");
    expect(markdown).not.toContain("家計");
    expect((await run("list_note_links", { noteId: workId })).links).toMatchObject([{ toNoteId: hiddenId, toTitle: null, target: "hidden" }]);
    await run("replace_note_body", { noteId: workId, markdown: `${markdown}\n\n追記`, bodyRevision });
    const unlimited = toolsOfClient({ repository });
    expect((await unlimited.run("list_note_links", { noteId: workId })).links).toMatchObject([{ toNoteId: hiddenId, toTitle: "家計", target: "ok" }]);
    expect((await unlimited.run("get_note", { noteId: workId })).markdown).toContain("追記");
  });

  it("戻すと範囲の外へ出るまとめての変更は、一覧に出さず、戻せない", async () => {
    const { repository, work, hiddenId, workId } = await notesInNotebooks();
    const { bulkChangeId } = await toolsOfClient({ repository }).run("update_notes", { updates: [{ noteId: hiddenId, notebookId: work.id }, { noteId: workId, pinned: true }] });
    const { run } = limitedTo(repository, work.id);
    expect(titlesOf(await run("search_notes"))).toContain("家計");
    expect((await run("list_bulk_changes")).bulkChanges).toEqual([]);
    await expect(run("undo_bulk_change", { bulkChangeId })).rejects.toThrow();
    expect(repository.note(hiddenId)?.content.notebookId).toBe(work.id);
  });
});

describe("本文の抜き書きを見せないクライアント", () => {
  it("検索の結果は題だけになり、題の無いメモの 1 行目も出ない", async () => {
    const { repository, home } = await notesInNotebooks();
    const { noteId: untitledId } = await toolsOfClient({ repository }).run("create_note", { title: "", notebookId: home.id, markdown: "題の無いメモの 1 行目" });
    const client = testClient({ includesExcerpts: false });
    const { run } = toolsOfClient({ repository, settings: client });
    const { notes } = await run("search_notes", { query: "残高" });
    expect(notes).toMatchObject([{ title: "家計" }]);
    expect(notes[0]).not.toHaveProperty("excerpt");
    const listed = await createMcpNoteResources({ repository, client, reportCall: () => {} }).list(undefined);
    expect(listed?.resources.find(({ uri }) => uri.endsWith(untitledId))?.name).toBe(translate("sidebar.untitled"));
  });

  it("期限の一覧は、チェックリストの項目の文を出さない", async () => {
    const { repository } = await newTestRepository();
    await toolsOfClient({ repository }).run("create_note", { title: "支払い", markdown: "- [ ] 口座の番号を控える 📅 2999-01-02 18:00" });
    const { items } = await toolsOfClient({ repository, settings: { includesExcerpts: false } }).run("list_due_items");
    expect(items).toMatchObject([{ title: "支払い", dueAt: "2999-01-02T18:00" }]);
    expect(items[0]).not.toHaveProperty("task");
  });
});

describe("操作の許可", () => {
  it("読み取り専用のクライアントには、読むツールだけを見せる", async () => {
    const { repository } = await newTestRepository();
    const { toolNames } = toolsOfClient({ repository, settings: { readOnly: true, permissions: PERMISSIONS } });
    expect(toolNames).toEqual(expect.arrayContaining(["search_notes", "get_note", "list_notebooks"]));
    expect(toolNames).not.toEqual(expect.arrayContaining(["create_note"]));
    expect(serverInstructionsFor(testClient({ readOnly: true }))).toContain("only read notes");
  });

  it("使わせないツールと、許可しない種類のツールは、一覧に出ない", async () => {
    const { repository } = await newTestRepository();
    const { toolNames } = toolsOfClient({ repository, settings: { disabledTools: ["create_note"], permissions: { ...PERMISSIONS, trash: "deny" } } });
    expect(toolNames).toContain("update_note");
    expect(toolNames.filter((name) => ["create_note", "move_notes_to_trash", "delete_notebook"].includes(name))).toEqual([]);
  });

  it("メモを読むのを毎回確認にすると、リソースには何も出さない", async () => {
    const { repository, workId } = await notesInNotebooks();
    const resources = createMcpNoteResources({ repository, client: testClient({ permissions: { ...PERMISSIONS, read: "ask" } }), reportCall: () => {} });
    expect((await resources.list(undefined))?.resources).toEqual([]);
    expect(await resources.read(`sedum-note://note/${workId}`)).toBeNull();
  });

  it("絞ったクライアントのリソースには、範囲の外のメモが出ない", async () => {
    const { repository, work, hiddenId, workId } = await notesInNotebooks();
    const client = testClient({ notebookIds: [work.id] });
    const resources = createMcpNoteResources({ repository: limitToNotebooks(repository, [work.id]), client, reportCall: () => {} });
    expect((await resources.list(undefined))?.resources.map(({ name }) => name).sort()).toEqual(["定例", "計画"].sort());
    expect(await resources.read(`sedum-note://note/${hiddenId}`)).toBeNull();
    expect(await resources.read(`sedum-note://note/${workId}`)).not.toBeNull();
  });
});

describe("毎回確認にした操作", () => {
  async function askingTools(answerApproval: () => Promise<McpApprovalAnswer>) {
    const { repository } = await newTestRepository();
    const note = await repository.createNote({ title: "前の題" });
    const reports: McpCallReport[] = [];
    const { run } = toolsOfClient({ repository, answerApproval, reportCall: (report) => reports.push(report), settings: { permissions: { ...PERMISSIONS, edit: "ask" } } });
    return { repository, note, run, reports, titleNow: () => repository.note(note.id)?.content.title };
  }

  it("許可すると行い、行ったことを記録する", async () => {
    const { note, run, reports, titleNow } = await askingTools(async () => "approved");
    await run("update_note", { noteId: note.id, title: "新しい題" });
    expect(titleNow()).toBe("新しい題");
    expect(reports).toMatchObject([{ toolName: "update_note", outcome: "done", preview: { kind: "updateNote", noteId: note.id } }]);
  });

  it("許可しなければ、何も変えずに、断られたことをクライアントへ返す", async () => {
    const { note, run, reports, titleNow } = await askingTools(async () => "rejected");
    await expect(run("update_note", { noteId: note.id, title: "新しい題" })).rejects.toThrow("did not approve");
    expect(titleNow()).toBe("前の題");
    expect(reports).toMatchObject([{ outcome: "rejected" }]);
  });

  it("答えが無ければ、何も変えずに、答えが無かったことをクライアントへ返す", async () => {
    const { note, run, titleNow } = await askingTools(async () => "unanswered");
    await expect(run("update_note", { noteId: note.id, title: "新しい題" })).rejects.toThrow("did not answer");
    expect(titleNow()).toBe("前の題");
  });

  it("答えを待つ間に本文が変わったら、行わない", async () => {
    const { repository } = await newTestRepository();
    const { noteId } = await toolsOfClient({ repository }).run("create_note", { title: "本文のメモ", markdown: "1 行目" });
    const { run } = toolsOfClient({
      repository, settings: { permissions: { ...PERMISSIONS, edit: "ask" } },
      answerApproval: async () => {
        await toolsOfClient({ repository }).run("append_to_note", { noteId, markdown: "利用者の追記" });
        return "approved";
      },
    });
    await expect(run("edit_note_text", { noteId, oldText: "1 行目", newText: "書き換え" })).rejects.toThrow("changed while the user was reviewing");
    expect((await toolsOfClient({ repository }).run("get_note", { noteId })).markdown).toContain("1 行目");
  });

  it("試すだけの呼び出しは、確認せずに行う", async () => {
    const { repository } = await newTestRepository();
    await toolsOfClient({ repository }).run("create_note", { title: "置き換え", markdown: "古い言葉" });
    const { run } = toolsOfClient({ repository, settings: { permissions: { ...PERMISSIONS, edit: "ask" } } });
    expect(await run("replace_text_in_notes", { oldText: "古い", newText: "新しい", dryRun: true })).toMatchObject({ replacementCount: 1 });
  });

  it("失敗した呼び出しも、記録に残す", async () => {
    const { run, reports } = await askingTools(async () => "approved");
    await expect(run("get_note", { noteId: "0".repeat(32) })).rejects.toThrow("there is no note");
    expect(reports).toEqual([{ toolName: "get_note", preview: null, outcome: "failed" }]);
  });
});
