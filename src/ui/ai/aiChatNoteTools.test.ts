import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { appendAttachmentImage, appendParagraph } from "../../core/notes/bodyFixtures";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { createChatNoteTools, MAX_NOTE_CHARACTERS } from "./aiChatNoteTools";

async function chatTools() {
  const { repository } = await newTestRepository();
  const tools = createChatNoteTools(repository);
  const run = async (name: string, toolArguments: Record<string, unknown>) =>
    (await tools.find((tool) => tool.name === name)!.prepare(toolArguments)).run() as Promise<Record<string, unknown>>;
  return { repository, run };
}

describe("AI チャットに渡すメモのツール", () => {
  it("長い本文は一部ずつ返し、全体を差し替えられる版は付けない", async () => {
    const { repository, run } = await chatTools();
    const note = await repository.createNote({ title: "長い" });
    for (let index = 0; index < 4; index += 1) {
      appendParagraph(note.body, "あ".repeat(MAX_NOTE_CHARACTERS / 2));
    }
    const read = await run("get_note", { noteId: note.id });
    expect(read).toMatchObject({ truncated: true, nextOffset: MAX_NOTE_CHARACTERS });
    expect(read).not.toHaveProperty("bodyRevision");
    const { blocks, nextBlockIndex } = await run("get_note_blocks", { noteId: note.id });
    expect([(blocks as unknown[]).length, nextBlockIndex]).toEqual([3, 3]);
  });

  it("添付の文字のファイルは読めるが、写真は読めないことを伝える", async () => {
    const { repository, run } = await chatTools();
    const note = await repository.createNote({ title: "資料" });
    const added = await run("add_attachment", { noteId: note.id, fileName: "a.txt", text: "中身" });
    expect((await run("read_attachment", { attachmentId: added.attachmentId })).text).toBe("中身");
    const photo = await repository.storeAttachment({ bytes: new Uint8Array([1]), mimeType: "image/png", fileName: "a.png" });
    appendAttachmentImage(note.body, photo);
    await expect(run("read_attachment", { attachmentId: photo.id })).rejects.toThrow("a.png is not a text file or a PDF");
  });
});
