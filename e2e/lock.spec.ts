import { expect, type Page, test } from "@playwright/test";
import { createNoteOnDesktop, openSettingsPage, PASSPHRASE, startLocalVault } from "./devices";

async function unlockApp(page: Page): Promise<void> {
  await page.getByLabel("パスフレーズ", { exact: true }).fill(PASSPHRASE);
  await page.getByRole("button", { name: "解除" }).click();
}

test("Ctrl+L でアプリをロックできる。直前に打った文字も、解除すると残っている", async ({ page }) => {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "買い物");
  await page.keyboard.type("牛乳を買う");
  await page.keyboard.press("Control+l");
  await expect(page.getByRole("heading", { name: "ロックを解除" })).toBeVisible();
  await expect(page.getByText("牛乳を買う")).toHaveCount(0);

  await unlockApp(page);
  await page.getByRole("button", { name: /買い物/ }).first().click();
  await expect(page.locator(".ProseMirror")).toHaveText("牛乳を買う");
});

test("ロックの直前に出ていた「元に戻す」の知らせは、ロックの画面に残さない", async ({ page }) => {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "捨てるメモ");
  await page.getByRole("button", { name: "その他の操作" }).last().click();
  await page.getByRole("menuitem", { name: "ゴミ箱に移動" }).click();
  const toast = page.getByRole("status").filter({ hasText: "ゴミ箱に移動しました" });
  await expect(toast).toBeVisible();
  await page.keyboard.press("Control+l");
  await expect(page.getByRole("heading", { name: "ロックを解除" })).toBeVisible();
  // 残すと、ロックの画面から「元に戻す」で、ロックしたあとのメモを書き換えられてしまう。知らせは 6 秒で消えるので、それより前に見る。
  await expect(toast).toHaveCount(0, { timeout: 1_000 });
});

test("ロックの解除で間違えたあと、パスフレーズを打ち直し始めると、誤りの表示が消える", async ({ page }) => {
  await startLocalVault(page);
  // ショートカットが届くよう、メモを開いて本文にフォーカスを置いてからロックする。
  await createNoteOnDesktop(page, "ロックの前のメモ");
  await page.keyboard.press("Control+l");
  await expect(page.getByRole("heading", { name: "ロックを解除" })).toBeVisible();
  await page.getByLabel("パスフレーズ", { exact: true }).fill("a wrong passphrase");
  await page.getByRole("button", { name: "解除" }).click();
  await expect(page.getByRole("alert")).toHaveText("パスフレーズが正しくありません。");
  await page.getByLabel("パスフレーズ", { exact: true }).fill("c");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("パスフレーズの変更で今のパスフレーズを間違えたあと、打ち直し始めると、誤りの表示が消える", async ({ page }) => {
  await startLocalVault(page);
  await openSettingsPage(page, "セキュリティ");
  await page.getByLabel("現在のパスフレーズ").fill("a wrong passphrase");
  await page.getByLabel("新しいパスフレーズ").fill("another long passphrase");
  await page.getByRole("button", { name: "パスフレーズを変更" }).click();
  await expect(page.getByRole("alert")).toHaveText("パスフレーズが正しくありません。");
  await page.getByLabel("現在のパスフレーズ").fill("c");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("打ってから 0.1 秒で読み込み直しても、打った字が残っている", async ({ page }) => {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "読み込み直す前のメモ");
  await page.keyboard.type("先に打った文");
  await expect(page.locator(".ProseMirror")).toContainText("先に打った文");
  // 最後の 1 字が本文に入った同じ場で時間を測り始める（試験とブラウザの往復の時間を入れない）。
  await page.evaluate(() => {
    document.querySelector(".ProseMirror")?.addEventListener("input", () => setTimeout(() => location.reload(), 100), { once: true });
  });
  await page.keyboard.type("Z");
  await page.waitForLoadState("load");

  await page.getByLabel("パスフレーズ", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("パスフレーズ", { exact: true }).press("Enter");
  await expect(page.locator(".ProseMirror")).toContainText("先に打った文Z");
});
