import { expect, type Page, test } from "@playwright/test";
import { createNoteOnDesktop, startLocalVault } from "./devices";

async function openNote(page: Page): Promise<void> {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "添付のメモ");
}

const attachFile = (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) =>
  page.locator('input[type="file"]:not([accept])').setInputFiles(file);

test("文字のファイルは、メモの中で中身を読める。種類の付いていない .md も読める", async ({ page }) => {
  await openNote(page);
  await attachFile(page, { name: "一覧.csv", mimeType: "text/csv", buffer: Buffer.from("品名,数量\nりんご,3\nみかん,12\n") });
  await expect(page.locator(".attachment-file")).toContainText("一覧.csv");
  await page.getByRole("button", { name: "一覧.csvをプレビュー" }).click();
  await expect(page.locator(".attachment-text-preview pre")).toHaveText("品名,数量\nりんご,3\nみかん,12\n");
  // もう一度押すと閉じる。
  await page.getByRole("button", { name: "一覧.csvをプレビュー" }).click();
  await expect(page.locator(".attachment-text-preview")).toHaveCount(0);

  await attachFile(page, { name: "README.md", mimeType: "application/octet-stream", buffer: Buffer.from("# 使い方\n<b>太字にしない</b>\n") });
  await page.getByRole("button", { name: "README.mdをプレビュー" }).click();
  // HTML は描画せず、文字のまま出す。
  await expect(page.locator(".attachment-text-preview pre")).toHaveText("# 使い方\n<b>太字にしない</b>\n");
  await expect(page.locator(".attachment-text-preview b")).toHaveCount(0);
});

test("Shift_JIS の文字のファイルも読め、大きなファイルは先頭だけを出して、そう知らせる", async ({ page }) => {
  await openNote(page);
  // 「日本語」の Shift_JIS。
  await attachFile(page, { name: "古いメモ.txt", mimeType: "text/plain", buffer: Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]) });
  await page.getByRole("button", { name: "古いメモ.txtをプレビュー" }).click();
  await expect(page.locator(".attachment-text-preview pre")).toHaveText("日本語");
  await page.getByRole("button", { name: "古いメモ.txtをプレビュー" }).click();

  await attachFile(page, { name: "server.log", mimeType: "application/octet-stream", buffer: Buffer.from("0123456789abcdef\n".repeat(20_000)) });
  await page.getByRole("button", { name: "server.logをプレビュー" }).click();
  await expect(page.locator(".attachment-text-preview")).toContainText("先頭の256 KBだけを表示しています。");
  expect((await page.locator(".attachment-text-preview pre").textContent())!.length).toBe(256 * 1024);
});

test("中を見られないファイルには、開くボタンを出さない", async ({ page }) => {
  await openNote(page);
  await attachFile(page, { name: "archive.zip", mimeType: "application/zip", buffer: Buffer.from("PK") });
  await expect(page.locator(".attachment-file")).toContainText("archive.zip");
  await expect(page.locator(".attachment-file button")).toHaveCount(1);
});

test("添付した動画は、メモの中で再生できる", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "試験用の動画（WebM）を、その場で作れるのは Chromium だけ");
  await openNote(page);
  // 色の変わる小さな動画を、画面の中で録って作る。
  const videoBase64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 120;
    const context2d = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start();
    for (let frame = 0; frame < 20; frame += 1) {
      context2d.fillStyle = `hsl(${frame * 18}, 70%, 50%)`;
      context2d.fillRect(0, 0, 160, 120);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  });
  await attachFile(page, { name: "録画.webm", mimeType: "video/webm", buffer: Buffer.from(videoBase64, "base64") });
  await page.getByRole("button", { name: "録画.webmを再生" }).click();
  const video = page.locator("video.attachment-video");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(160);
});

test("この環境が再生できない動画は、保存して開くよう案内する", async ({ page }) => {
  await openNote(page);
  await attachFile(page, { name: "壊れた動画.mp4", mimeType: "video/mp4", buffer: Buffer.from("これは動画ではない") });
  await page.getByRole("button", { name: "壊れた動画.mp4を再生" }).click();
  await expect(page.locator(".attachment-file")).toContainText("この動画は、この環境では再生できません。保存して、ほかのアプリで開いてください。");
});

test("添付のボタンを押したあとに別のファイルを添付しても、先の添付は消えず、すぐ下に入る", async ({ page }) => {
  await openNote(page);
  await attachFile(page, { name: "一覧.csv", mimeType: "text/csv", buffer: Buffer.from("品名,数量\n") });
  // ボタンを押すと、その添付が選ばれた状態になる。
  await page.getByRole("button", { name: "一覧.csvをプレビュー" }).click();
  await attachFile(page, { name: "補足.txt", mimeType: "text/plain", buffer: Buffer.from("補足") });
  await expect(page.locator(".attachment-file .attachment-file-name")).toHaveText(["一覧.csv", "補足.txt"]);
  // 先の添付のプレビューは開いたままで、あとの添付のプレビューは開いていない。
  await expect(page.locator(".attachment-text-preview pre")).toHaveText("品名,数量\n");
});
