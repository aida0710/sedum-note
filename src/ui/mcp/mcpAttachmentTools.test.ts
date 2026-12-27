import { describe, expect, it } from "vitest";
import { McpToolMedia } from "../../core/mcp/mcpDefinition";
import { base64ToBytes, bytesToBase64 } from "../../core/crypto/base64";
import { appendAttachmentFile, appendAttachmentImage } from "../../core/notes/bodyFixtures";
import { bodyJsonOf } from "../noteTools/documentJson";
import { toolsOver } from "./mcpToolFixtures";

const PHOTO_BYTES = new Uint8Array([137, 80, 78, 71]);
// 「日本語」の Shift_JIS。
const SHIFT_JIS_BYTES = new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);

async function noteWithAttachments() {
  const over = await toolsOver();
  const { repository, run } = over;
  const { notebookId } = await run("create_notebook", { name: "仕事" });
  const note = await repository.createNote({ title: "議事録", notebookId });
  const photo = await repository.storeAttachment({ bytes: PHOTO_BYTES, mimeType: "image/png", fileName: "Board.png" });
  const memo = await repository.storeAttachment({ bytes: SHIFT_JIS_BYTES, mimeType: "text/plain", fileName: "memo.txt" });
  const archive = await repository.storeAttachment({ bytes: new Uint8Array([1, 2, 3]), mimeType: "application/zip", fileName: "data.zip" });
  appendAttachmentImage(note.body, photo);
  appendAttachmentFile(note.body, memo);
  appendAttachmentFile(note.body, archive);
  await repository.flush();
  return { ...over, note, notebookId, photo, memo, archive };
}

describe("MCP の添付の一覧と読み取り", () => {
  it("ノートブック・種類・ファイル名で絞り込み、続きがあれば nextOffset を返す", async () => {
    const { run, note, notebookId, photo } = await noteWithAttachments();
    const names = async (toolArguments: Record<string, unknown>) => (await run("list_attachments", toolArguments)).attachments.map(({ fileName }: { fileName: string }) => fileName);
    expect(await names({ noteId: note.id })).toEqual(["Board.png", "memo.txt", "data.zip"]);
    expect(await names({ notebookId, kind: "text" })).toEqual(["memo.txt"]);
    expect(await names({ fileName: "board" })).toEqual(["Board.png"]);
    const first = await run("list_attachments", { limit: 1 });
    expect(first).toMatchObject({ totalCount: 3, nextOffset: 1, attachments: [{ attachmentId: photo.id, kind: "image", byteLength: PHOTO_BYTES.length, noteId: note.id, noteTitle: "議事録" }] });
  });

  it("文字のファイルは文字で、写真は画像で、ほかは base64 で読める", async () => {
    const { run, photo, memo, archive } = await noteWithAttachments();
    expect((await run("read_attachment", { attachmentId: memo.id })).text).toBe("日本語");
    expect(await run("read_attachment", { attachmentId: memo.id, offset: 1, maxCharacters: 1 })).toMatchObject({ text: "本", totalCharacters: 3, nextOffset: 2 });
    const image = await run("read_attachment", { attachmentId: photo.id });
    expect(image).toBeInstanceOf(McpToolMedia);
    expect(image.image).toEqual({ mimeType: "image/png", base64: bytesToBase64(PHOTO_BYTES) });
    await expect(run("read_attachment", { attachmentId: archive.id })).rejects.toThrow('data.zip is not a text file or a PDF or an image; use format "base64"');
    const file = await run("read_attachment", { attachmentId: archive.id, format: "base64" });
    expect(base64ToBytes(file.base64)).toEqual(new Uint8Array([1, 2, 3]));
    expect(file).toMatchObject({ totalBytes: 3, offset: 0 });
  });
});

describe("MCP の添付の追加と変更", () => {
  it("文字か base64 からファイルを作り、見出しの節か本文の終わりに添付する", async () => {
    const { repository, run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "資料", markdown: "## 図\n\n## 表" });
    const image = await run("add_attachment", { noteId, fileName: "図.png", base64: bytesToBase64(PHOTO_BYTES), heading: "図" });
    const csv = await run("add_attachment", { noteId, fileName: "数.csv", text: "a,b\n" });
    expect([image, csv]).toMatchObject([{ kind: "image", mimeType: "image/png" }, { kind: "text", mimeType: "text/csv" }]);
    expect((bodyJsonOf(repository.note(noteId)!.body).content ?? []).map(({ type }) => type)).toEqual(["heading", "attachmentImage", "heading", "attachmentFile", "paragraph"]);
    expect(await repository.readAttachment(image.attachmentId)).toEqual(PHOTO_BYTES);
    expect((await run("read_attachment", { attachmentId: csv.attachmentId })).text).toBe("a,b\n");
    expect((await repository.noteVersions(noteId))[0]!.changedBy).toBe("mcp");
  });

  it("中身の無い呼び出し、読めない base64、使えないファイル名、無い見出しは、何も足さずに断る", async () => {
    const { run } = await toolsOver();
    const { noteId } = await run("create_note", { title: "資料" });
    await expect(run("add_attachment", { noteId, fileName: "a.txt" })).rejects.toThrow("as either text or base64");
    await expect(run("add_attachment", { noteId, fileName: "a.bin", base64: "%%%" })).rejects.toThrow("base64 is not valid base64");
    await expect(run("add_attachment", { noteId, fileName: "a/b.txt", text: "x" })).rejects.toThrow("fileName must not be empty and must not contain /");
    await expect(run("add_attachment", { noteId, fileName: "a.txt", text: "x", heading: "無い" })).rejects.toThrow("there is no heading");
    expect((await run("get_note", { noteId })).attachments).toEqual([]);
  });

  it("名前と、写真の幅・配置を変えられる。写真でないものの幅は断る", async () => {
    const { run, note, photo, memo } = await noteWithAttachments();
    await run("update_attachment", { noteId: note.id, attachmentId: photo.id, fileName: "会議室", width: 320, alignment: "left" });
    await run("update_attachment", { noteId: note.id, attachmentId: memo.id, fileName: "控え.txt" });
    await expect(run("update_attachment", { noteId: note.id, attachmentId: memo.id, width: 100 })).rejects.toThrow("only an image has a width");
    expect((bodyJsonOf(note.body).content ?? []).filter(({ attrs }) => attrs?.attachmentId === photo.id)).toMatchObject([{ attrs: { fileName: "会議室.png", width: 320, align: "left" } }]);
    expect((await run("list_attachments", { noteId: note.id })).attachments.map(({ fileName }: { fileName: string }) => fileName)).toEqual(["会議室.png", "控え.txt", "data.zip"]);
  });
});
