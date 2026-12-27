import { blockLineText, ensureBlockId, findBlock, linkableBlocks } from "../../core/notes/bodyBlocks";
import "fake-indexeddb/auto";
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { McpTool } from "../../core/mcp/mcpServer";
import { appendAttachmentFile, appendAttachmentImage, appendParagraph } from "../../core/notes/bodyFixtures";
import { ATTACHMENT_IMAGE_NODE, bodyPlainText } from "../../core/notes/bodyText";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { documentSchema } from "../editor/documentSchema";
import { bodyRevisionOf } from "../noteTools/bodyRevision";
import { bodyJsonOf } from "../noteTools/documentJson";
import { createMcpNoteTools } from "./mcpNoteTools";

async function toolsOver(allowPermanentDelete = false): Promise<{ repository: NoteRepository; run: (name: string, toolArguments?: Record<string, unknown>) => Promise<any> }> {
  const { repository } = await newTestRepository();
  const tools = createMcpNoteTools(repository, { allowPermanentDelete });
  const run = async (name: string, toolArguments: Record<string, unknown> = {}) => {
    const tool: McpTool | undefined = tools.find((candidate) => candidate.name === name);
    if (!tool) {
      throw new Error(`no tool ${name}`);
    }
    return tool.run(toolArguments);
  };
  return { repository, run };
}

describe("MCP のメモのツール", () => {
  it("メモを作り、検索して、Markdown で読める", async () => {
    const { run } = await toolsOver();
    const { notebookId } = await run("create_notebook", { name: "旅行" });
    const created = await run("create_note", { title: "沖縄", markdown: "## 持ち物\n\n- [ ] 日焼け止め #todo\n", notebookId });
    const found = await run("search_notes", { query: "日焼け止め" });
    expect(found.notes.map((note: { noteId: string; title: string; tags: string[] }) => [note.noteId, note.title, note.tags])).toEqual([[created.noteId, "沖縄", ["todo"]]]);
    expect((await run("search_notes", { notebookId })).totalCount).toBe(1);
    expect((await run("search_notes", { tag: "todo" })).totalCount).toBe(1);
    expect((await run("search_notes", { query: "無い言葉" })).totalCount).toBe(0);
    const read = await run("get_note", { noteId: created.noteId });
    expect(read.markdown).toContain("## 持ち物");
    expect(read.markdown).toContain("- [ ] 日焼け止め #todo");
    expect((await run("list_notebooks")).notebooks).toEqual([{ notebookId, name: "旅行", noteCount: 1, totalNoteCount: 1, children: [] }]);
    expect((await run("list_tags")).tags).toEqual([{ tag: "todo", count: 1 }]);
  });

  it("読んだ Markdown をそのまま書き戻しても、写真・メモへのリンク・表・ブロックの ID が本文に残る", async () => {
    const { repository, run } = await toolsOver();
    const linked = await repository.createNote({ title: "リンク先" });
    const note = await repository.createNote({ title: "議事録" });
    const photo = await repository.storeAttachment({ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", fileName: "board (1).png" });
    appendParagraph(note.body, "決まったこと");
    const blockId = ensureBlockId(linkableBlocks(note.body)[0]!.element);
    appendAttachmentImage(note.body, photo);
    await run("append_to_note", { noteId: note.id, markdown: `[リンク先](sedum-note://note/${linked.id})\n\n| a | b |\n|---|---|\n| 1 | 2 |\n` });

    const { markdown: before, bodyRevision } = await run("get_note", { noteId: note.id });
    expect(before).toContain(`![board (1).png](sedum-note://attachment/${photo.id})`);
    await run("replace_note_body", { noteId: note.id, markdown: before, bodyRevision });
    const after = await run("get_note", { noteId: note.id });
    expect(after.markdown).toBe(before);
    expect(after.attachments).toEqual([photo]);
    expect(repository.note(note.id)!.body.toString()).toContain("<notelink noteId=");
    expect(before).toContain(`決まったこと ^${blockId}`);
    expect(blockLineText(findBlock(repository.note(note.id)!.body, blockId)!)).toBe("決まったこと");
  });

  it("本文を置き換える前の状態が作ってすぐのメモでも履歴に残り、置き換えた結果が MCP の編集として残る", async () => {
    const { repository, run } = await toolsOver();
    const { noteId, bodyRevision } = await run("create_note", { title: "下書き", markdown: "利用者が書いた文" });
    await run("replace_note_body", { noteId, markdown: "AI が書き換えた文", bodyRevision });
    expect(bodyPlainText(repository.note(noteId)!.body)).toBe("AI が書き換えた文");
    expect((await repository.noteVersions(noteId)).map((version) => [version.changedBy, version.plainText])).toEqual([["mcp", "AI が書き換えた文"], [undefined, "利用者が書いた文"]]);
  });

  it("追記は、今ある本文を残して末尾に足し、足す前と後の状態を履歴に残す", async () => {
    const { repository, run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "買い物", markdown: "牛乳" });
    await run("append_to_note", { noteId, markdown: "- 卵\n- パン" });
    expect(bodyPlainText(repository.note(noteId)!.body)).toBe("牛乳\n卵\nパン");
    expect((await repository.noteVersions(noteId)).map((version) => [version.changedBy, version.plainText])).toEqual([["mcp", "牛乳\n卵\nパン"], [undefined, "牛乳"]]);
  });

  it("タイトル・ノートブック・ピン留めを変え、ゴミ箱へ入れて戻せる", async () => {
    const { run } = await toolsOver();
    const { notebookId } = await run("create_notebook", { name: "仕事" });
    const { noteId } = await run("create_note", { title: "古い名前" });
    expect(await run("update_note", { noteId, title: "新しい名前", notebookId, pinned: true }))
      .toMatchObject({ title: "新しい名前", notebookId, pinned: true, bookmarked: false });
    expect((await run("move_note_to_trash", { noteId })).inTrash).toBe(true);
    expect((await run("search_notes", {})).totalCount).toBe(0);
    expect((await run("search_notes", { inTrash: true })).totalCount).toBe(1);
    expect((await run("restore_note_from_trash", { noteId })).inTrash).toBe(false);
    await run("rename_notebook", { notebookId, name: "しごと" });
    await run("delete_notebook", { notebookId });
    expect((await run("get_note", { noteId })).notebookId).toBeNull();
  });

  it("無い ID・形の違う引数は、理由を伝えて断る", async () => {
    const { run } = await toolsOver();
    await expect(run("get_note", { noteId: "0".repeat(32) })).rejects.toThrow("there is no note with that id");
    await expect(run("create_note", { title: 1 })).rejects.toThrow("title must be a string");
    await expect(run("create_note", { title: "a", notebookId: "f".repeat(32) })).rejects.toThrow("there is no notebook");
  });

  it("完全な削除のツールは、許したときだけあり、ゴミ箱のメモだけを消す", async () => {
    await expect((await toolsOver()).run("delete_note_permanently", {})).rejects.toThrow("no tool");
    const { repository, run } = await toolsOver(true);
    const { noteId } = await run("create_note", { title: "消すメモ" });
    await expect(run("delete_note_permanently", { noteId })).rejects.toThrow("move the note to the trash first");
    await run("move_note_to_trash", { noteId });
    await run("delete_note_permanently", { noteId });
    expect(repository.note(noteId)).toBeUndefined();
  });
});

describe("MCP で本文を読んで書き戻したときに残るもの", () => {
  it("太字・斜体・取り消し線・コード・下線と、添付ファイルが残る", async () => {
    const { repository, run } = await toolsOver();
    const report = await repository.storeAttachment({ bytes: new Uint8Array([1, 2, 3, 4]), mimeType: "application/pdf", fileName: "report.pdf" });
    const note = await repository.createNote({ title: "書式のメモ" });
    appendAttachmentFile(note.body, report);
    const marked = (text: string, mark: string) => ({ type: "text", text, marks: [{ type: mark }] });
    const space = { type: "text", text: " " };
    const staged = new Y.Doc().getXmlFragment("staged");
    prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: [{ type: "paragraph", content: [
      marked("太字", "bold"), space, marked("斜体", "italic"), space, marked("取り消し", "strike"), space, marked("コード", "code"), space, marked("下線", "underline"),
    ] }] }, staged);
    note.body.insert(note.body.length, staged.toArray().map((node) => node.clone() as Y.XmlElement));

    const { markdown: before, bodyRevision } = await run("get_note", { noteId: note.id });
    // 何も変えずに書き戻しても、本文も履歴も変わらない。
    await run("replace_note_body", { noteId: note.id, markdown: before, bodyRevision });
    expect(await repository.noteVersions(note.id)).toEqual([]);
    await run("replace_note_body", { noteId: note.id, markdown: `${before}\n足した段落\n`, bodyRevision });
    const body = repository.note(note.id)!.body.toString();
    for (const kept of ["<bold>太字</bold>", "<italic>斜体</italic>", "<strike>取り消し</strike>", "<code>コード</code>", "<underline>下線</underline>", "<attachmentfile", "足した段落"]) {
      expect(body).toContain(kept);
    }
    expect((await run("get_note", { noteId: note.id })).attachments).toEqual([report]);
    // 書き換える前と後の本文が履歴にある。
    expect((await repository.noteVersions(note.id)).map((version) => version.changedBy)).toEqual(["mcp", undefined]);
  });

  it("本文の差し替えは、直していないブロックの文字色を残す", async () => {
    const { repository, run } = await toolsOver();
    const note = await repository.createNote({ title: "色のメモ" });
    const staged = new Y.Doc().getXmlFragment("staged");
    prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "赤い文字", marks: [{ type: "textColor", attrs: { color: "red" } }] }] },
      { type: "paragraph", content: [{ type: "text", text: "直す文字" }] },
    ] }, staged);
    note.body.insert(0, staged.toArray().map((node) => node.clone() as Y.XmlElement));
    await run("replace_note_body", { noteId: note.id, markdown: "赤い文字\n\n直した文字\n", bodyRevision: bodyRevisionOf(note.body) });
    const body = repository.note(note.id)!.body.toString();
    expect(body).toContain("<textColor color=\"red\">赤い文字</textColor>");
    expect(body).toContain("直した文字");
    expect(body).not.toContain("直す文字");
  });
});

const MISSING_ID = "0".repeat(32);

function writeBlocks(body: Y.XmlFragment, blocks: Array<Record<string, unknown>>) {
  prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: blocks }, body);
}

describe("MCP の本文の読み書きで、中身を取り違えない・失わない", () => {
  it("記号を含む文字を、エスケープせずに返す。書式と読み違える字だけをエスケープし、format が text なら画面に出るとおりの文字を返す", async () => {
    const { repository, run } = await toolsOver();
    const note = await repository.createNote({ title: "接続先" });
    writeBlocks(note.body, [
      { type: "paragraph", content: [{ type: "text", text: "API_KEY=a&b_c<d> [本番]" }] },
      { type: "paragraph", content: [{ type: "text", text: "p*ss*w" }] },
    ]);
    const { markdown, bodyRevision } = await run("get_note", { noteId: note.id });
    expect(markdown).toBe("API_KEY=a&b_c<d> [本番]\n\np\\*ss\\*w");
    expect((await run("get_note", { noteId: note.id, format: "text" })).text).toBe("API_KEY=a&b_c<d> [本番]\np*ss*w");
    expect((await run("replace_note_body", { noteId: note.id, markdown, bodyRevision })).changed).toBe(false);
  });

  it("読んだあとで利用者が書いた本文の差し替えは、何も書かずに断る。読み直した版でなら差し替えられ、結果の版で続けて直せる", async () => {
    const { repository, run } = await toolsOver();
    const { noteId, bodyRevision } = await run("create_note", { title: "メモ", markdown: "元の文" });
    appendParagraph(repository.note(noteId)!.body, "利用者が足した文");
    await expect(run("replace_note_body", { noteId, markdown: "AI の文", bodyRevision })).rejects.toThrow("the body changed after you read it");
    await expect(run("append_to_note", { noteId, markdown: "AI の文", bodyRevision })).rejects.toThrow("the body changed after you read it");
    expect(bodyPlainText(repository.note(noteId)!.body)).toBe("元の文\n利用者が足した文");
    const read = await run("get_note", { noteId });
    const replaced = await run("replace_note_body", { noteId, markdown: `${read.markdown}\n\nAI の文`, bodyRevision: read.bodyRevision });
    const appended = await run("append_to_note", { noteId, markdown: "続き", bodyRevision: replaced.bodyRevision });
    expect(appended.bodyRevision).toBe((await run("get_note", { noteId })).bodyRevision);
    expect(await run("append_to_note", { noteId, markdown: "読まずに足す" })).not.toHaveProperty("bodyRevision");
  });

  it("差し替えの結果に、変わった所の前と後、本文から消えた添付、消えた書式、書いたとおりには入らなかった画像が入る。dryRun なら書かない", async () => {
    const { repository, run } = await toolsOver();
    const photo = await repository.storeAttachment({ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", fileName: "board.png" });
    const note = await repository.createNote({ title: "議事録" });
    writeBlocks(note.body, [
      { type: "paragraph", content: [{ type: "text", text: "至急", marks: [{ type: "textColor", attrs: { color: "red" } }] }] },
      { type: "paragraph", content: [{ type: "text", text: "残す段落" }] },
      { type: ATTACHMENT_IMAGE_NODE, attrs: { attachmentId: photo.id, fileName: photo.fileName, mimeType: photo.mimeType, byteLength: photo.byteLength } },
    ]);
    const { bodyRevision } = await run("get_note", { noteId: note.id });
    const change = { noteId: note.id, markdown: "残す段落\n\n![図](https://example.com/a.png)", bodyRevision };
    const expected = {
      changed: true,
      removedAttachments: [{ attachmentId: photo.id, fileName: "board.png" }],
      lostFormatting: [{ format: "textColor", before: 2, after: 0 }],
      warnings: [expect.stringContaining("https://example.com/a.png was written as a plain link")],
    };
    const before = String(note.body);
    const checked = await run("replace_note_body", { ...change, dryRun: true });
    expect(checked).toMatchObject({ dryRun: true, bodyRevision, ...expected });
    expect(checked.changes[0]).toEqual({ before: "至急", after: "" });
    expect(String(note.body)).toBe(before);
    expect(await repository.noteVersions(note.id)).toEqual([]);
    expect(await run("replace_note_body", change)).toMatchObject(expected);
    expect(bodyPlainText(note.body)).toContain("残す段落");
  });

  it("写真のリンクを別のメモへ移すと、幅と位置も移る", async () => {
    const { repository, run } = await toolsOver();
    const photo = await repository.storeAttachment({ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", fileName: "board.png" });
    const note = await repository.createNote({ title: "元のメモ" });
    writeBlocks(note.body, [{ type: ATTACHMENT_IMAGE_NODE, attrs: { attachmentId: photo.id, fileName: photo.fileName, mimeType: photo.mimeType, byteLength: photo.byteLength, width: 320, align: "left" } }]);
    const { markdown } = await run("get_note", { noteId: note.id });
    const { noteId } = await run("create_note", { title: "移した先", markdown });
    const moved = repository.note(noteId)!.body.get(0) as Y.XmlElement;
    expect([moved.getAttribute("attachmentId"), Number(moved.getAttribute("width")), moved.getAttribute("align")]).toEqual([photo.id, 320, "left"]);
  });

  it("先のメモが無くなった埋め込みも読め、その行を消せば本文から消える", async () => {
    const { repository, run } = await toolsOver();
    const note = await repository.createNote({ title: "まとめ" });
    writeBlocks(note.body, [{ type: "paragraph", content: [{ type: "text", text: "前の段落" }] }, { type: "blockEmbed", attrs: { noteId: MISSING_ID, blockId: null } }]);
    const { markdown, bodyRevision } = await run("get_note", { noteId: note.id });
    expect(markdown).toContain(`[missing note](sedum-note://note/${MISSING_ID})`);
    // 残したまま書き戻しても失われず、知らせも出ない。
    expect(await run("replace_note_body", { noteId: note.id, markdown, bodyRevision })).toMatchObject({ changed: false, warnings: [] });
    await run("replace_note_body", { noteId: note.id, markdown: "前の段落", bodyRevision });
    expect(String(repository.note(note.id)!.body)).not.toContain("blockembed");
  });

  it("見出しだけの項目や空の引用のような、本文に入らない形の Markdown も、消えない形にして入れる", async () => {
    const { repository, run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "形", markdown: "- # 項目の見出し\n\n>\n\n終わり" });
    expect(bodyPlainText(repository.note(noteId)!.body)).toContain("項目の見出し");
    expect(() => documentSchema().nodeFromJSON(bodyJsonOf(repository.note(noteId)!.body)).check()).not.toThrow();
  });

  it("ゴミ箱のメモを変えると、ゴミ箱にあることを結果で知らせる", async () => {
    const { run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "捨てたメモ" });
    expect((await run("update_note", { noteId, pinned: true })).warnings).toEqual([]);
    await run("move_note_to_trash", { noteId });
    expect((await run("append_to_note", { noteId, markdown: "追記" })).warnings).toEqual([expect.stringContaining("this note is in the trash")]);
  });
});

describe("MCP のツールの引数", () => {
  it("知らない名前・足りない引数・型の違う値は、まとめて伝えて断り、何も変えない", async () => {
    const { repository, run } = await toolsOver();
    await expect(run("create_note", { title: "a", notebookID: MISSING_ID })).rejects.toThrow("there is no argument named notebookID (did you mean notebookId?)");
    await expect(run("update_note", { pinned: "yes" })).rejects.toThrow("noteId is required; pinned must be true or false");
    await expect(run("get_note", { noteId: MISSING_ID, format: "html" })).rejects.toThrow('format must be one of "markdown", "text"');
    expect(repository.notes()).toEqual([]);
  });

  it("親のノートブックに null を渡すと、一番上の階層に作る", async () => {
    const { run } = await toolsOver();
    expect((await run("create_notebook", { name: "旅行", parentNotebookId: null })).parentNotebookId).toBeNull();
  });
});

describe("MCP の検索", () => {
  // 親子のノートブックに 1 つずつ、どこにも入れないものを 1 つ、テンプレートを 1 つ置く。
  async function searchableNotes() {
    const over = await toolsOver();
    const { repository, run } = over;
    const parent = (await run("create_notebook", { name: "仕事" })).notebookId as string;
    const child = (await run("create_notebook", { name: "会議", parentNotebookId: parent })).notebookId as string;
    await run("create_note", { title: "企画", markdown: "#Todo 見積もり", notebookId: parent });
    await run("create_note", { title: "議事録", markdown: `${"前置き。".repeat(100)}決定事項は見積もりの送付 #todo`, notebookId: child });
    await run("create_note", { title: "買い物", markdown: "牛乳 #home" });
    await repository.createNote({ title: "議事録のひな形", isTemplate: true, notebookId: child });
    const titles = async (toolArguments: Record<string, unknown>) => (await run("search_notes", { sortOrder: "title", ...toolArguments })).notes.map((note: { title: string }) => note.title).sort();
    return { ...over, parent, child, titles };
  }

  it("条件をいくつ渡しても、全部に当てはまるメモだけを返す", async () => {
    const { run, parent, child, titles } = await searchableNotes();
    expect(await titles({ tag: "todo", notebookId: child })).toEqual(["議事録"]);
    expect(await titles({ tag: "home", notebookId: child })).toEqual([]);
    const { noteId } = await run("create_note", { title: "捨てた見積もり", markdown: "#todo", notebookId: parent });
    await run("move_note_to_trash", { noteId });
    expect(await titles({ inTrash: true, tag: "todo", notebookId: parent })).toEqual(["捨てた見積もり"]);
    expect(await titles({ inTrash: true, tag: "home" })).toEqual([]);
  });

  it("ノートブックでの絞り込みは、中のノートブックのメモも含む。含めないことも、どこにも入れていないメモだけにすることもできる", async () => {
    const { parent, titles } = await searchableNotes();
    expect(await titles({ notebookId: parent })).toEqual(["企画", "議事録"].sort());
    expect(await titles({ notebookId: parent, includeInnerNotebooks: false })).toEqual(["企画"]);
    expect(await titles({ notebookId: null })).toEqual(["買い物"]);
  });

  it("タグは、# の有無と大文字・小文字を区別しない", async () => {
    const { titles } = await searchableNotes();
    for (const tag of ["todo", "#todo", "TODO"]) {
      expect(await titles({ tag })).toEqual(["企画", "議事録"].sort());
    }
  });

  it("テンプレートは、頼まれたときだけ返す。ノートブックの一覧の件数は、検索の件数と合う", async () => {
    const { run, parent, child, titles } = await searchableNotes();
    expect(await titles({ isTemplate: true })).toEqual(["議事録のひな形"]);
    expect((await run("list_notebooks")).notebooks).toEqual([{
      notebookId: parent, name: "仕事", noteCount: 1, totalNoteCount: 2,
      children: [{ notebookId: child, name: "会議", noteCount: 1, totalNoteCount: 1, children: [] }],
    }]);
    expect((await run("search_notes", { notebookId: parent })).totalCount).toBe(2);
  });

  it("抜き書きは、検索の言葉が当たった所の前後にする", async () => {
    const { run } = await searchableNotes();
    const [found] = (await run("search_notes", { query: "決定事項" })).notes;
    expect(found.excerpt).toContain("決定事項は見積もりの送付");
  });

  it("新しく更新した順に返し、ピン留めを先にしない。limit より多ければ、nextOffset から続きを読める", async () => {
    let now = Date.parse("2026-12-01T00:00:00Z");
    const { repository } = await newTestRepository(() => new Date(now));
    const tools = createMcpNoteTools(repository, { allowPermanentDelete: false });
    const search = async (toolArguments: Record<string, unknown>): Promise<any> => tools.find(({ name }) => name === "search_notes")!.run(toolArguments);
    for (const [title, pinned] of [["1 日", true], ["2 日", false], ["3 日", false]] as const) {
      await repository.createNote({ title, pinned });
      now += 24 * 60 * 60 * 1_000;
    }
    const titlesOf = (result: { notes: Array<{ title: string }> }) => result.notes.map((note) => note.title);
    const first = await search({ limit: 2 });
    expect([titlesOf(first), first.totalCount, first.nextOffset]).toEqual([["3 日", "2 日"], 3, 2]);
    const rest = await search({ limit: 2, offset: first.nextOffset });
    expect([titlesOf(rest), rest.nextOffset]).toEqual([["1 日"], undefined]);
    expect(titlesOf(await search({ pinned: true }))).toEqual(["1 日"]);
    expect(titlesOf(await search({ createdFrom: "2026-12-02T00:00:00Z", createdUntil: "2026-12-03T00:00:00Z" }))).toEqual(["2 日"]);
    expect(titlesOf(await search({ sortOrder: "createdAtOldestFirst" }))).toEqual(["1 日", "2 日", "3 日"]);
    await expect(search({ updatedFrom: "来週" })).rejects.toThrow("updatedFrom must be a date");
  });
});
