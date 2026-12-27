import { describe, expect, it } from "vitest";
import { appendParagraph } from "../../core/notes/bodyFixtures";
import { bodyPlainText } from "../../core/notes/bodyText";
import { toolsOver, writeBlocks } from "./mcpToolFixtures";

const MINUTES = "前書き\n\n## 決定\n\n- 予算\n\n### 補足\n\n細かい話\n\n## 宿題\n\n- [ ] 見積もり\n";

async function minutesNote() {
  const over = await toolsOver();
  const { noteId } = await over.run("create_note", { title: "議事録", markdown: MINUTES });
  const markdown = async (): Promise<string> => (await over.run("get_note", { noteId })).markdown;
  return { ...over, noteId, markdown };
}

describe("MCP の本文への追記", () => {
  it("見出しを指すと、その節の終わりに足す。小さい見出しの節も、その中に含む", async () => {
    const { run, noteId, markdown } = await minutesNote();
    await run("append_to_note", { noteId, heading: "決定", markdown: "決定の終わり" });
    expect(await markdown()).toBe(MINUTES.replace("細かい話", "細かい話\n\n決定の終わり").trimEnd());
  });

  it("atStart なら、見出しのすぐ下か、本文の先頭に足す", async () => {
    const { run, noteId, markdown } = await minutesNote();
    await run("append_to_note", { noteId, heading: "## 宿題", markdown: "期限は金曜", atStart: true });
    await run("append_to_note", { noteId, markdown: "先頭の文", atStart: true });
    expect(await markdown()).toBe(`先頭の文\n\n${MINUTES.replace("## 宿題", "## 宿題\n\n期限は金曜").trimEnd()}`);
  });

  it("見出しが無いか、同じ見出しが 2 つあるときは、何も書かずに断る", async () => {
    const { run, noteId, markdown } = await minutesNote();
    await expect(run("append_to_note", { noteId, heading: "結論", markdown: "文" })).rejects.toThrow('there is no heading "結論"; the headings are: "決定", "補足", "宿題"');
    expect(await markdown()).toBe(MINUTES.trimEnd());
    await run("append_to_note", { noteId, markdown: "## 決定" });
    await expect(run("append_to_note", { noteId, heading: "決定", markdown: "文" })).rejects.toThrow('2 headings read "決定"');
  });
});

describe("MCP の edit_note_text", () => {
  it("書いてある一部だけを置き換え、同じ段落のほかの文字の色を残す", async () => {
    const { repository, run } = await toolsOver();
    const note = await repository.createNote({ title: "色" });
    writeBlocks(note.body, [{ type: "paragraph", content: [{ type: "text", text: "至急", marks: [{ type: "textColor", attrs: { color: "red" } }] }, { type: "text", text: "の会議は月曜" }] }]);
    expect(await run("edit_note_text", { noteId: note.id, oldText: "月曜", newText: "**火曜**" })).toMatchObject({ changed: true, replacementCount: 1 });
    expect(String(note.body)).toContain('<textColor color="red">至急</textColor>の会議は<bold>火曜</bold>');
    expect((await repository.noteVersions(note.id)).map(({ changedBy }) => changedBy)).toEqual(["mcp", undefined]);
  });

  it("2 か所にある文字は断り、replaceAll なら全部を置き換える", async () => {
    const { run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "文", markdown: "A 案と A 案" });
    await expect(run("edit_note_text", { noteId, oldText: "A 案", newText: "B 案" })).rejects.toThrow("oldText appears 2 times");
    await expect(run("edit_note_text", { noteId, oldText: "C 案", newText: "B 案" })).rejects.toThrow("oldText is not in the body");
    expect(await run("edit_note_text", { noteId, oldText: "A 案", newText: "B 案", replaceAll: true })).toMatchObject({ replacementCount: 2 });
    expect((await run("get_note", { noteId })).markdown).toBe("B 案と B 案");
  });

  it("行をまたぐ文字も置き換えられ、空の文字を渡すと消える", async () => {
    const { run, noteId, markdown } = await minutesNote();
    await run("edit_note_text", { noteId, oldText: "### 補足\n\n細かい話\n\n", newText: "" });
    expect(await markdown()).toBe("前書き\n\n## 決定\n\n- 予算\n\n## 宿題\n\n- [ ] 見積もり");
  });

  it("dryRun なら、変わる所だけを返して書かない", async () => {
    const { run, noteId, markdown } = await minutesNote();
    expect(await run("edit_note_text", { noteId, oldText: "前書き", newText: "はじめに", dryRun: true }))
      .toMatchObject({ dryRun: true, changes: [{ before: "前書き", after: "はじめに" }] });
    expect(await markdown()).toBe(MINUTES.trimEnd());
  });
});

describe("MCP のブロックごとの読み書き", () => {
  it("見出しの節だけを読め、headingsOnly なら、見出しと節の終わりの番号だけを返す", async () => {
    const { run, noteId } = await minutesNote();
    const section = await run("get_note_blocks", { noteId, heading: "決定" });
    expect(section.blocks.map(({ blockIndex, markdown }: { blockIndex: number; markdown: string }) => [blockIndex, markdown]))
      .toEqual([[1, "## 決定"], [2, "- 予算"], [3, "### 補足"], [4, "細かい話"]]);
    const outline = await run("get_note_blocks", { noteId, headingsOnly: true });
    expect(outline.blocks.map(({ blockIndex, headingLevel, sectionLastBlockIndex }: Record<string, number>) => [blockIndex, headingLevel, sectionLastBlockIndex]))
      .toEqual([[1, 2, 4], [3, 3, 4], [5, 2, 6]]);
  });

  it("maxCharacters で止めたときは、nextBlockIndex から続きを読める", async () => {
    const { run, noteId } = await minutesNote();
    const first = await run("get_note_blocks", { noteId, maxCharacters: 5 });
    expect([first.blocks.length, first.blockCount, first.nextBlockIndex]).toEqual([2, 7, 2]);
    const rest = await run("get_note_blocks", { noteId, firstBlockIndex: first.nextBlockIndex });
    expect([rest.blocks.length, rest.nextBlockIndex]).toEqual([5, undefined]);
  });

  it("番号で指したブロックの前後に足し、範囲を差し替え、消せる。結果の版で続けて直せる", async () => {
    const { run, noteId, markdown } = await minutesNote();
    let { bodyRevision } = await run("get_note_blocks", { noteId });
    const edit = async (toolArguments: Record<string, unknown>) => { ({ bodyRevision } = await run("edit_note_blocks", { noteId, bodyRevision, ...toolArguments })); };
    await edit({ operation: "insertAfter", firstBlockIndex: 6, markdown: "終わり" });
    await edit({ operation: "delete", firstBlockIndex: 3, lastBlockIndex: 4 });
    await edit({ operation: "replace", firstBlockIndex: 2, markdown: "- 予算\n- 日程" });
    await edit({ operation: "insertBefore", firstBlockIndex: 0, markdown: "# 題" });
    expect(await markdown()).toBe("# 題\n\n前書き\n\n## 決定\n\n- 予算\n- 日程\n\n## 宿題\n\n- [ ] 見積もり\n\n終わり");
  });

  it("差し替えた範囲でも、変えていない文字の色は残る", async () => {
    const { repository, run } = await toolsOver();
    const note = await repository.createNote({ title: "色" });
    writeBlocks(note.body, [{ type: "paragraph", content: [{ type: "text", text: "至急", marks: [{ type: "textColor", attrs: { color: "red" } }] }, { type: "text", text: "の件" }] }]);
    const { bodyRevision } = await run("get_note_blocks", { noteId: note.id });
    await run("edit_note_blocks", { noteId: note.id, bodyRevision, operation: "replace", firstBlockIndex: 0, markdown: "至急の会議" });
    expect(String(note.body)).toContain('<textColor color="red">至急</textColor>の会議');
  });

  it("一部だけを読んだ版では、本文の全体を差し替えられない", async () => {
    const { run, noteId } = await minutesNote();
    const { bodyRevision } = await run("get_note_blocks", { noteId, heading: "宿題" });
    await expect(run("replace_note_body", { noteId, markdown: "宿題だけ", bodyRevision })).rejects.toThrow("came from reading only part of the body");
  });

  it("読んだあとで本文が変わったときと、無い番号のときは、何も書かずに断る", async () => {
    const { repository, run, noteId } = await minutesNote();
    const { bodyRevision } = await run("get_note_blocks", { noteId });
    await expect(run("edit_note_blocks", { noteId, bodyRevision, operation: "delete", firstBlockIndex: 7 })).rejects.toThrow("the body has 7 blocks, numbered from 0 to 6");
    appendParagraph(repository.note(noteId)!.body, "利用者の文");
    await expect(run("edit_note_blocks", { noteId, bodyRevision, operation: "delete", firstBlockIndex: 0 })).rejects.toThrow("the body changed after you read it");
    expect(bodyPlainText(repository.note(noteId)!.body)).toContain("前書き");
  });
});

describe("MCP の check_tasks", () => {
  it("項目の文字で指してチェックを付け外しでき、子の項目とほかの項目は変わらない", async () => {
    const { run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "買い物", markdown: "- [ ] 牛乳\n  - [ ] 低脂肪\n- [x] **卵** 10 個\n- [ ] パン" });
    await run("check_tasks", { noteId, tasks: ["牛乳", "- [ ] パン"], checked: true });
    await run("check_tasks", { noteId, tasks: ["**卵** 10 個"], checked: false });
    expect((await run("get_note", { noteId })).markdown).toBe("- [x] 牛乳\n  - [ ] 低脂肪\n- [ ] **卵** 10 個\n- [x] パン");
  });

  it("見つからない項目と、同じ文字の項目が 2 つあるときは、まとめて伝えて断る", async () => {
    const { run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "買い物", markdown: "- [ ] 牛乳\n- [ ] 牛乳" });
    await expect(run("check_tasks", { noteId, tasks: ["牛乳", "卵"], checked: true })).rejects.toThrow('2 checklist items read "牛乳"; use edit_note_text with the lines around it; there is no checklist item "卵"');
  });
});

describe("MCP の replace_text_in_notes", () => {
  async function notesToReplace() {
    const over = await toolsOver();
    const { run } = over;
    const { notebookId } = await run("create_notebook", { name: "仕事" });
    const first = (await run("create_note", { title: "旧社名の件", markdown: "旧**社名**と旧社名 #work\n\n[旧社名](https://example.com/旧社名)", notebookId })).noteId as string;
    const second = (await run("create_note", { title: "控え", markdown: "旧社名" })).noteId as string;
    const trashed = (await run("create_note", { title: "捨てた", markdown: "旧社名" })).noteId as string;
    await run("move_notes_to_trash", { noteIds: [trashed] });
    const markdownOf = async (noteId: string): Promise<string> => (await run("get_note", { noteId })).markdown;
    return { ...over, notebookId, first, second, trashed, markdownOf };
  }

  it("本文の文字をまとめて置き換え、リンク先・タイトル・ゴミ箱のメモは変えない。変えたメモの前の状態は履歴に残る", async () => {
    const { repository, run, first, second, trashed, markdownOf } = await notesToReplace();
    expect(await run("replace_text_in_notes", { oldText: "旧社名", newText: "$1社" })).toMatchObject({ noteCount: 2, replacementCount: 4 });
    expect(await markdownOf(first)).toBe("$1社と$1社 #work\n\n[$1社](https://example.com/旧社名)");
    expect([await markdownOf(second), await markdownOf(trashed)]).toEqual(["$1社", "旧社名"]);
    expect(repository.note(first)!.content.title).toBe("旧社名の件");
    expect((await repository.noteVersions(second)).map(({ changedBy, plainText }) => [changedBy, plainText])).toEqual([["mcp", "$1社"], [undefined, "旧社名"]]);
  });

  it("ノートブック・タグ・メモの ID で絞り込め、dryRun なら件数だけを返す", async () => {
    const { run, notebookId, first, second, markdownOf } = await notesToReplace();
    const found = async (toolArguments: Record<string, unknown>) =>
      (await run("replace_text_in_notes", { oldText: "旧社名", newText: "新社名", dryRun: true, ...toolArguments })).notes.map(({ noteId, replacementCount }: Record<string, unknown>) => [noteId, replacementCount]);
    expect(await found({ notebookId })).toEqual([[first, 3]]);
    expect(await found({ tag: "#work" })).toEqual([[first, 3]]);
    expect(await found({ noteIds: [second] })).toEqual([[second, 1]]);
    expect(await markdownOf(second)).toBe("旧社名");
  });
});
