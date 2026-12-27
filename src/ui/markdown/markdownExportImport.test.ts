import "fake-indexeddb/auto";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { appendAttachmentImage, appendParagraph } from "../../core/notes/bodyFixtures";
import * as Y from "yjs";
import { bodyLinkedNoteIds, bodyPlainText, FOOTNOTE_NODE } from "../../core/notes/bodyText";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { exportNotesAsFiles } from "./noteFileExport";
import { importMarkdownNotes, type ImportSourceFile } from "./markdownImport";

const newRepository = async () => (await newTestRepository()).repository;

const exportAll = (repository: NoteRepository) =>
  exportNotesAsFiles({ repository, notes: repository.notes(), format: "markdown", language: "ja", untitledName: "無題のメモ", archiveName: "export" });

function unzipToSources(zip: Uint8Array): ImportSourceFile[] {
  return Object.entries(unzipSync(zip)).map(([path, bytes]) => ({ path, bytes }));
}

describe("Markdown の書き出しと取り込み", () => {
  it("ノートブックをフォルダに、添付を attachments に置いた zip を書き出す", async () => {
    const repository = await newRepository();
    const work = await repository.createNotebook("仕事");
    const minutes = await repository.createNotebook("議事録", work.id);
    const note = await repository.createNote({ title: "週次: 11/10", notebookId: minutes.id });
    appendParagraph(note.body, "決まったこと");
    appendAttachmentImage(note.body, await repository.storeAttachment({ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", fileName: "board.png" }));
    await repository.createNote({ title: "" });
    await repository.createNote({ title: "" });

    const exported = await exportAll(repository);
    const files = unzipSync(exported.bytes);
    expect(Object.keys(files).sort()).toEqual(["attachments/board.png", "仕事/議事録/週次_ 11_10.md", "無題のメモ (2).md", "無題のメモ.md"]);
    expect(files["attachments/board.png"]).toEqual(new Uint8Array([1, 2, 3]));
    const markdown = strFromU8(files["仕事/議事録/週次_ 11_10.md"]!);
    expect(markdown).toContain('title: "週次: 11/10"');
    expect(markdown).toContain("![board.png](../../attachments/board.png)");
  });

  it("書き出した zip を別のメモ帳に取り込むと、ノートブック・タイトル・本文・添付が戻る", async () => {
    const source = await newRepository();
    const trip = await source.createNotebook("旅行");
    const note = await source.createNote({ title: "沖縄", notebookId: trip.id });
    appendParagraph(note.body, "2日目はシュノーケル");
    appendAttachmentImage(note.body, await source.storeAttachment({ bytes: new Uint8Array([9, 8, 7]), mimeType: "image/png", fileName: "beach.png" }));
    await source.flush();

    const target = await newRepository();
    const { noteIds } = await importMarkdownNotes(target, unzipToSources((await exportAll(source)).bytes));
    const [imported] = target.notes();
    expect(noteIds).toEqual([imported!.id]);
    expect(target.notebooks().map((notebook) => notebook.content.name)).toEqual(["旅行"]);
    expect([imported!.content.title, imported!.content.notebookId, bodyPlainText(imported!.body)]).toEqual(["沖縄", target.notebooks()[0]!.id, "2日目はシュノーケル"]);
    expect(imported!.content.attachments.map((attachment) => [attachment.fileName, attachment.mimeType])).toEqual([["beach.png", "image/png"]]);
    expect(await target.readAttachment(imported!.content.attachments[0]!.id)).toEqual(new Uint8Array([9, 8, 7]));
  });

  it("プロパティは、先頭の項目として書き出され、取り込むとノートブックのプロパティと値に戻る", async () => {
    const source = await newRepository();
    const books = await source.createNotebook("読書");
    const status = await source.saveNotebookProperty(books.id, { name: "状態", type: "select", options: ["未読", "読了"], order: 1 });
    const pages = await source.saveNotebookProperty(books.id, { name: "ページ数", type: "number", options: [], order: 2 });
    const note = await source.createNote({ title: "吾輩は猫である", notebookId: books.id });
    await source.setNotePropertyValue(note.id, status.id, "読了");
    await source.setNotePropertyValue(note.id, pages.id, 512);
    await source.createNote({ title: "添付なしで 2 件にして zip にする" });

    const exported = await exportAll(source);
    const markdown = strFromU8(unzipSync(exported.bytes)["読書/吾輩は猫である.md"]!);
    expect(markdown).toContain('状態: "読了"');
    expect(markdown).toContain("ページ数: 512");

    const target = await newRepository();
    await importMarkdownNotes(target, unzipToSources(exported.bytes));
    const importedNotebook = target.notebooks().find((notebook) => notebook.content.name === "読書")!;
    expect(importedNotebook.content.properties.map((property) => [property.name, property.type])).toEqual([["状態", "text"], ["ページ数", "text"]]);
    const imported = target.notes().find((candidate) => candidate.content.title === "吾輩は猫である")!;
    const valueOf = (name: string) => imported.content.propertyValues[importedNotebook.content.properties.find((property) => property.name === name)!.id];
    expect([valueOf("状態"), valueOf("ページ数")]).toEqual(["読了", "512"]);
  });

  it("添付の無いメモ 1 件は、Markdown のファイル 1 つで書き出す", async () => {
    const repository = await newRepository();
    const note = await repository.createNote({ title: "買い物" });
    appendParagraph(note.body, "牛乳");
    const exported = await exportAll(repository);
    expect([exported.suggestedName, exported.mimeType]).toEqual(["買い物.md", "text/markdown"]);
    // 試験のメモは、作ったときの空の段落の後ろに本文が入るので、本文の前の空行の数は問わない。
    expect(strFromU8(exported.bytes)).toMatch(/^---\ntitle: "買い物"\ncreated: "[^"]+"\nupdated: "[^"]+"\nsedum-note-id: "[0-9a-f]{32}"\n---\n\s*牛乳\n?$/);
  });

  it("タイトルの書いていない Markdown は、ファイル名をタイトルにする。Markdown が 1 つも無ければ断る", async () => {
    const repository = await newRepository();
    await importMarkdownNotes(repository, [{ path: "読書メモ.md", bytes: new TextEncoder().encode("# 第1章\n") }]);
    expect(repository.notes().map((note) => note.content.title)).toEqual(["読書メモ"]);
    await expect(importMarkdownNotes(repository, [{ path: "photo.png", bytes: new Uint8Array([1]) }])).rejects.toThrow();
  });

  it("たくさん取り込んでも、画面への変更の知らせは 1 回で、進み具合は 1 件ごとに届く", async () => {
    const repository = await newRepository();
    let notificationCount = 0;
    repository.subscribe(() => {
      notificationCount += 1;
    });
    const progress: string[] = [];
    const sources = ["一.md", "二.md", "三.md"].map((path) => ({ path, bytes: new TextEncoder().encode("本文\n") }));
    await importMarkdownNotes(repository, sources, ({ done, total }) => progress.push(`${done}/${total}`));
    expect(repository.notes()).toHaveLength(3);
    expect(notificationCount).toBe(1);
    expect(progress).toEqual(["0/3", "1/3", "2/3", "3/3"]);
  });
});

describe("テキストの書き出しの、文字として持っていないもの", () => {
  it("数式は式を、ほかのメモへのリンクは題を出す", async () => {
    const repository = await newRepository();
    const linked = await repository.createNote({ title: "リンク先の題" });
    const note = await repository.createNote({ title: "式とリンク" });
    const inlineMath = new Y.XmlElement("inlineMath");
    inlineMath.setAttribute("latex", "E=mc^2");
    const noteLink = new Y.XmlElement("noteLink");
    noteLink.setAttribute("noteId", linked.id);
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [new Y.XmlText("式は "), inlineMath, new Y.XmlText(" 参照: "), noteLink]);
    const blockMath = new Y.XmlElement("blockMath");
    blockMath.setAttribute("latex", "a^2+b^2=c^2");
    note.body.insert(0, [paragraph, blockMath]);

    const exported = await exportNotesAsFiles({ repository, notes: [note], format: "text", language: "ja", untitledName: "無題のメモ", archiveName: "export" });
    expect(strFromU8(exported.bytes)).toBe("式とリンク\n\n式は E=mc^2 参照: リンク先の題\na^2+b^2=c^2\n");
  });
});

describe("Markdown の取り込みのパス", () => {
  it("「/」で始まるパスや「..」を含むパスから、名前が空や「..」のノートブックを作らない", async () => {
    const repository = await newRepository();
    const markdown = new TextEncoder().encode("本文");
    await importMarkdownNotes(repository, [{ path: "/abs/first.md", bytes: markdown }, { path: "../../evil/second.md", bytes: markdown }, { path: "./third.md", bytes: markdown }]);
    expect(repository.notebooks().map((notebook) => notebook.content.name).sort()).toEqual(["abs", "evil"]);
    expect(repository.notes().map((note) => note.content.title).sort()).toEqual(["first", "second", "third"]);
  });
});

describe("テキストの書き出しの脚注", () => {
  // 「本文」のあとに脚注の印（文は「補足 <1>」）を置いた段落。
  async function repositoryWithFootnote(): Promise<NoteRepository> {
    const repository = await newRepository();
    const note = await repository.createNote({ title: "脚注つき" });
    const footnote = new Y.XmlElement(FOOTNOTE_NODE);
    footnote.setAttribute("text", "補足 <1>");
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [new Y.XmlText("本文"), footnote]);
    note.body.insert(0, [paragraph]);
    return repository;
  }
  it("テキストでは、脚注の文を本文の後ろに出す", async () => {
    const repository = await repositoryWithFootnote();
    const exported = await exportNotesAsFiles({ repository, notes: repository.notes(), format: "text", language: "ja", untitledName: "無題のメモ", archiveName: "export" });
    expect(strFromU8(exported.bytes)).toBe("脚注つき\n\n本文\n\n* 補足 <1>\n");
  });
});


// 本文に、ほかのメモを指すノード（noteLink か blockEmbed）を 1 つ足す。
function appendNoteReference(body: Y.XmlFragment, nodeName: "noteLink" | "blockEmbed", { noteId, blockId = null }: { noteId: string; blockId?: string | null }): void {
  const reference = new Y.XmlElement(nodeName);
  reference.setAttribute("noteId", noteId);
  if (blockId !== null) {
    reference.setAttribute("blockId", blockId);
  }
  if (nodeName === "blockEmbed") {
    body.insert(body.length, [reference]);
    return;
  }
  const paragraph = new Y.XmlElement("paragraph");
  paragraph.insert(0, [new Y.XmlText("参照: "), reference]);
  body.insert(body.length, [paragraph]);
}

// 本文の中の、ほかのメモを指すノードを「種類 メモの題 #ブロック」の形で並べる。
function referencesIn(repository: NoteRepository, title: string): string[] {
  const references: string[] = [];
  const visit = (node: unknown): void => {
    if (node instanceof Y.XmlElement && (node.nodeName === "noteLink" || node.nodeName === "blockEmbed")) {
      const blockId = node.getAttribute("blockId");
      references.push(`${node.nodeName} ${repository.note(String(node.getAttribute("noteId")))?.content.title}${blockId ? ` #${blockId}` : ""}`);
    }
    if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
      node.toArray().forEach(visit);
    }
  };
  visit(repository.notes().find((note) => note.content.title === title)!.body);
  return references;
}

describe("書き出したファイルを取り込み直したときの、メモの間のリンクと作成日時", () => {
  it("リンク・ブロックへのリンク・埋め込みは、一緒に取り込んだメモを指す。互いに指していても、題の無いメモを指していても戻る", async () => {
    const source = await newRepository();
    const plan = await source.createNote({ title: "計画" });
    const packing = await source.createNote({ title: "持ち物" });
    const untitled = await source.createNote({ title: "" });
    appendNoteReference(plan.body, "noteLink", { noteId: packing.id });
    appendNoteReference(plan.body, "noteLink", { noteId: packing.id, blockId: "1a-2b" });
    appendNoteReference(plan.body, "noteLink", { noteId: untitled.id });
    appendNoteReference(packing.body, "blockEmbed", { noteId: plan.id, blockId: "3c-4d" });

    const target = await newRepository();
    await importMarkdownNotes(target, unzipToSources((await exportAll(source)).bytes));
    expect(referencesIn(target, "計画")).toEqual(["noteLink 持ち物", "noteLink 持ち物 #1a-2b", "noteLink "]);
    expect(referencesIn(target, "持ち物")).toEqual(["blockEmbed 計画 #3c-4d"]);
  });

  it("書き出した元のメモ帳に取り込むと、取り込んだメモは取り込んだ写しを指し、一緒に取り込まなかったメモへのリンクは元のメモを指す", async () => {
    const repository = await newRepository();
    const plan = await repository.createNote({ title: "計画" });
    const packing = await repository.createNote({ title: "持ち物" });
    const budget = await repository.createNote({ title: "予算" });
    appendNoteReference(plan.body, "noteLink", { noteId: packing.id });
    appendNoteReference(plan.body, "noteLink", { noteId: budget.id });
    const exported = await exportNotesAsFiles({ repository, notes: [plan, packing], format: "markdown", language: "ja", untitledName: "無題のメモ", archiveName: "export" });
    await importMarkdownNotes(repository, unzipToSources(exported.bytes));

    const importedPlan = repository.notes().find((note) => note.content.title === "計画" && note.id !== plan.id)!;
    const importedPacking = repository.notes().find((note) => note.content.title === "持ち物" && note.id !== packing.id)!;
    expect(bodyLinkedNoteIds(importedPlan.body)).toEqual([importedPacking.id, budget.id]);
    expect(bodyLinkedNoteIds(plan.body)).toEqual([packing.id, budget.id]);
  });

  it("作成日時が戻る。日時として読めない値と、書いていないファイルは、取り込んだ日時にする", async () => {
    const repository = await newRepository();
    const importedAt = (await repository.createNote({ title: "比べるためのメモ" })).content.createdAt;
    const fileWith = (path: string, text: string) => ({ path, bytes: new TextEncoder().encode(text) });
    await importMarkdownNotes(repository, [
      fileWith("日時.md", '---\ncreated: "2024-03-01T02:03:04.000Z"\n---\n本文\n'),
      fileWith("日付だけ.md", "---\ncreated: 2024-03-01\n---\n本文\n"),
      fileWith("読めない.md", "---\ncreated: 春ごろ\n---\n本文\n"),
      fileWith("無い.md", "本文\n"),
    ]);
    const createdAtOf = (title: string) => repository.notes().find((note) => note.content.title === title)!.content.createdAt;
    expect(createdAtOf("日時")).toBe("2024-03-01T02:03:04.000Z");
    expect(createdAtOf("日付だけ")).toBe(new Date(2024, 2, 1).toISOString());
    expect([createdAtOf("読めない"), createdAtOf("無い")].every((createdAt) => createdAt >= importedAt)).toBe(true);
  });
});
