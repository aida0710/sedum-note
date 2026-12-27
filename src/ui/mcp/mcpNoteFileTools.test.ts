// メモの書き出しと取り込みのツールの試験。

import { describe, expect, it } from "vitest";
import { bytesToBase64 } from "../../core/crypto/base64";
import { appendAttachmentImage } from "../../core/notes/bodyFixtures";
import { toolsOver } from "./mcpToolFixtures";

const PICTURE = new Uint8Array([1, 2, 3, 4]);

describe("MCP の export_notes と import_notes", () => {
  it("書き出したファイルと添付をそのまま取り込むと、ノートブック・添付・メモ同士のリンクが戻る", async () => {
    const source = await toolsOver();
    const { notebookId } = await source.run("create_notebook", { name: "旅行" });
    const { noteId: plan } = await source.run("create_note", { title: "計画", markdown: "行き先", notebookId });
    appendAttachmentImage(source.repository.note(plan)!.body, await source.repository.storeAttachment({ bytes: PICTURE, mimeType: "image/png", fileName: "地図.png" }));
    await source.run("create_note", { title: "控え", markdown: `[計画](sedum-note://note/${plan}) を見る` });

    const { totalCount, files, attachments } = await source.run("export_notes");
    expect(totalCount).toBe(2);
    expect(files.map(({ path }: { path: string }) => path)).toEqual(["旅行/計画.md", "控え.md"]);
    expect(attachments).toEqual([{ path: "attachments/地図.png", attachmentId: expect.any(String), byteLength: PICTURE.length }]);
    const { base64 } = await source.run("read_attachment", { attachmentId: attachments[0].attachmentId, format: "base64" });
    expect(base64).toBe(bytesToBase64(PICTURE));

    const target = await toolsOver();
    const { notes } = await target.run("import_notes", { files: [...files.map(({ path, text }: { path: string; text: string }) => ({ path, text })), { path: attachments[0].path, base64 }] });
    expect(notes).toMatchObject([{ title: "計画", notebookId: expect.any(String) }, { title: "控え", notebookId: null }]);
    expect((await target.run("get_note", { noteId: notes[0].noteId })).attachments).toMatchObject([{ fileName: "地図.png" }]);
    expect((await target.run("list_note_links", { noteId: notes[0].noteId })).links).toMatchObject([{ fromTitle: "控え", target: "ok" }]);
  });

  it("続きを読むときも、同じ名前のメモのファイル名が重ならない", async () => {
    const { run } = await toolsOver();
    for (const markdown of ["1", "2", "3"]) {
      await run("create_note", { title: "同じ名前", markdown });
    }
    const first = await run("export_notes", { limit: 2, format: "text" });
    const second = await run("export_notes", { limit: 2, format: "text", offset: first.nextOffset });
    expect(new Set([...first.files, ...second.files].map(({ path }: { path: string }) => path)).size).toBe(3);
    expect(second).not.toHaveProperty("nextOffset");
  });

  it("Markdown のファイルが無ければ断る", async () => {
    const { repository, run } = await toolsOver();
    await expect(run("import_notes", { files: [{ path: "a.png", base64: "AAAA" }] })).rejects.toThrow();
    await expect(run("import_notes", { files: [{ path: "a.md" }] })).rejects.toThrow("either text or base64");
    expect(repository.notes()).toEqual([]);
  });
});
