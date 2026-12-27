import { describe, expect, it } from "vitest";
import { appendParagraph } from "../../core/notes/bodyFixtures";
import { toolsOver, writeBlocks } from "./mcpToolFixtures";

const FRUITS = "| 品名 | 数 |\n| --- | ---: |\n| りんご | 3 |\n| みかん | 12 |\n| なし | 1 |";

async function tableNote(markdown = FRUITS) {
  const { repository, run } = await toolsOver();
  const { noteId } = await run("create_note", { title: "在庫", markdown });
  const table = async (toolArguments: Record<string, unknown> = {}) => run("get_table", { noteId, ...toolArguments });
  const edit = async (toolArguments: Record<string, unknown>) => run("edit_table", { noteId, bodyRevision: (await table({ tableIndex: 0 })).bodyRevision, ...toolArguments });
  const rows = async (): Promise<string[][]> => (await table()).rows;
  return { repository, run, noteId, table, edit, rows };
}

describe("MCP の表の読み書き", () => {
  it("セルの中身と、Markdown には出ない列の幅・文字揃え・背景色・結合を返す", async () => {
    const { table, edit } = await tableNote();
    await edit({ operation: "setColumnWidth", column: 0, width: 200 });
    await edit({ operation: "setBackground", row: 1, column: 0, lastRow: 2, color: "yellow" });
    await edit({ operation: "mergeCells", row: 2, column: 0, lastRow: 3 });
    expect(await table()).toMatchObject({
      tableIndex: 0, tableCount: 1, rowCount: 4, columnCount: 2,
      rows: [["品名", "数"], ["りんご", "3"], ["みかん\n\nなし", "12"], ["", "1"]],
      hasHeaderRow: true, hasHeaderColumn: false,
      columns: [{ width: 200, alignment: null }, { width: null, alignment: "right" }],
      mergedCells: [{ row: 2, column: 0, rowSpan: 2, columnSpan: 1 }],
      cellColors: [{ row: 1, column: 0, color: "yellow" }, { row: 2, column: 0, color: "yellow" }],
    });
  });

  it("セルだけを書き換え、ほかのセルと、同じセルの変えていない文字の色を残す。区切りの | や改行も入れられる", async () => {
    const { repository, run } = await toolsOver();
    const note = await repository.createNote({ title: "表" });
    const cell = (type: string, content: unknown[]) => ({ type, content: [{ type: "paragraph", content }] });
    const red = (text: string) => ({ type: "text", text, marks: [{ type: "textColor", attrs: { color: "red" } }] });
    writeBlocks(note.body, [{ type: "table", content: [
      { type: "tableRow", content: [cell("tableHeader", [{ type: "text", text: "件名" }]), cell("tableHeader", [red("期限")])] },
      { type: "tableRow", content: [cell("tableCell", [red("至急"), { type: "text", text: "の件" }]), cell("tableCell", [])] },
    ] }]);
    const { bodyRevision } = await run("get_table", { noteId: note.id });
    await run("edit_table", { noteId: note.id, bodyRevision, operation: "setCells", cells: [{ row: 1, column: 0, markdown: "至急の会議" }, { row: 1, column: 1, markdown: "a|b\n**金曜**" }] });
    const body = String(note.body);
    expect(body).toContain('<textColor color="red">至急</textColor>の会議');
    expect(body).toContain('<textColor color="red">期限</textColor>');
    expect((await run("get_table", { noteId: note.id })).rows).toEqual([["件名", "期限"], ["至急の会議", "a|b<br>**金曜**"]]);
  });

  it("行と列を足せる。位置を渡さなければ終わりに足し、足した行にも列の文字揃えが付く", async () => {
    const { run, noteId, edit } = await tableNote();
    await edit({ operation: "insertRows", lines: [["ぶどう", "7"], ["もも"]] });
    await edit({ operation: "insertColumns", column: 1, lines: [["産地", "青森"]] });
    expect(String((await run("get_note", { noteId })).markdown).trim().split("\n").map((line) => line.replace(/\s+/g, ""))).toEqual([
      "|品名|産地|数|", "|---|---|---:|", "|りんご|青森|3|", "|みかん||12|", "|なし||1|", "|ぶどう||7|", "|もも|||",
    ]);
  });

  it("一番上に行を足すと、足した行がヘッダー行になる", async () => {
    const { edit, rows, table } = await tableNote();
    await edit({ operation: "insertRows", row: 0, lines: [["新しい見出し", ""]] });
    expect((await rows()).slice(0, 2)).toEqual([["新しい見出し", ""], ["品名", "数"]]);
    expect(await table()).toMatchObject({ hasHeaderRow: true, hasHeaderColumn: false });
  });

  it("行と列を消し、動かし、ソートできる。ヘッダー行はソートで動かない", async () => {
    const { edit, rows } = await tableNote();
    await edit({ operation: "sortRows", column: 1, direction: "descending" });
    expect(await rows()).toEqual([["品名", "数"], ["みかん", "12"], ["りんご", "3"], ["なし", "1"]]);
    await edit({ operation: "moveRow", row: 3, toRow: 1 });
    await edit({ operation: "moveColumn", column: 1, toColumn: 0 });
    expect(await rows()).toEqual([["数", "品名"], ["1", "なし"], ["12", "みかん"], ["3", "りんご"]]);
    await edit({ operation: "deleteRows", row: 1, lastRow: 2 });
    await edit({ operation: "deleteColumns", column: 0 });
    expect(await rows()).toEqual([["品名"], ["りんご"]]);
  });

  it("結合を分け、文字揃えとヘッダーを変え、背景色と列の幅を外せる", async () => {
    const { edit, table } = await tableNote();
    await edit({ operation: "mergeCells", row: 1, column: 0, lastColumn: 1 });
    await edit({ operation: "splitCell", row: 1, column: 0 });
    await edit({ operation: "setAlignment", column: 0, lastColumn: 1, alignment: "center" });
    await edit({ operation: "setHeaders", headerRow: false, headerColumn: true });
    await edit({ operation: "setColumnWidth", column: 0, width: 200 });
    await edit({ operation: "setColumnWidth", column: 0, width: null });
    await edit({ operation: "setBackground", row: 0, column: 0, color: "red" });
    await edit({ operation: "setBackground", row: 0, column: 0, color: null });
    expect(await table()).toMatchObject({
      hasHeaderRow: false, hasHeaderColumn: true, mergedCells: [], cellColors: [],
      columns: [{ width: null, alignment: "center" }, { width: null, alignment: "center" }],
    });
  });

  it("表がいくつもあるときは tableIndex で指し、ほかの表は変わらない", async () => {
    const { table, edit } = await tableNote(`${FRUITS}\n\n間の文\n\n| a |\n| --- |\n| 1 |`);
    await expect(table()).rejects.toThrow("this note has 2 tables; pass a tableIndex from 0 to 1");
    await edit({ tableIndex: 1, operation: "setCells", cells: [{ row: 1, column: 0, markdown: "2" }] });
    expect((await table({ tableIndex: 1 })).rows).toEqual([["a"], ["2"]]);
    expect((await table({ tableIndex: 0 })).rows[1]).toEqual(["りんご", "3"]);
  });

  it("表に無い番号・足りない引数・結合に掛かるソートは、理由を伝えて断る", async () => {
    const { run, edit, rows } = await tableNote();
    await expect(edit({ operation: "setCells", cells: [{ row: 4, column: 0, markdown: "x" }] })).rejects.toThrow("cells[0].row must be from 0 to 3");
    await expect(edit({ operation: "moveRow", row: 1 })).rejects.toThrow("moveRow needs toRow");
    await expect(edit({ operation: "insertRows", lines: [["a", "b", "c"]] })).rejects.toThrow("lines[0] has 3 cells, but there is room for 2");
    await expect(edit({ operation: "deleteRows", row: 0, lastRow: 3 })).rejects.toThrow("this would delete every row");
    await edit({ operation: "mergeCells", row: 1, column: 0, lastRow: 2 });
    await expect(edit({ operation: "sortRows", column: 0 })).rejects.toThrow("merged cells are in the way");
    expect(await rows()).toHaveLength(4);
    const { noteId } = await run("create_note", { title: "表なし", markdown: "文" });
    await expect(run("get_table", { noteId })).rejects.toThrow("there is no table in this note");
  });

  it("読んだあとで本文が変わったときは、何も書かずに断る。dryRun なら、変わる所だけを返して書かない", async () => {
    const { repository, run, noteId, edit, rows, table } = await tableNote();
    expect(await edit({ operation: "deleteRows", row: 1, dryRun: true })).toMatchObject({ dryRun: true, changed: true, rowCount: 3 });
    expect(await rows()).toHaveLength(4);
    const { bodyRevision } = await table();
    appendParagraph(repository.note(noteId)!.body, "利用者の文");
    await expect(run("edit_table", { noteId, bodyRevision, operation: "deleteRows", row: 1 })).rejects.toThrow("the body changed after you read it");
  });
});
