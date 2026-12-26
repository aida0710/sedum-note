import { expect, test } from "@playwright/test";
import { createNoteButton, DESKTOP_VIEWPORT, PASSPHRASE, PHONE_VIEWPORT, startLocalVault } from "./devices";

test("最初の画面は、題の上にアプリのアイコンと名前を出し、鍵のアイコンは出さない", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".entry-card");
  await expect(card.locator(".entry-brand")).toHaveText("Sedum Note");
  await expect(card.locator(".entry-brand img")).toHaveAttribute("src", /app-icon\.png$/);
  await expect(card.getByRole("heading", { name: "メモを始める" }).locator("svg")).toHaveCount(0);
});

test("同期の欄を開いても、カードの上の端は動かず、中だけが送れて「作成」のボタンは窓の中に残る", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const card = page.locator(".entry-card");
  const topBefore = (await card.boundingBox())!.y;
  await page.getByLabel("ほかのデバイスと同期する").check();
  await expect(page.getByText("同期先の種類")).toBeVisible();
  expect((await card.boundingBox())!.y).toBe(topBefore);
  // ページは送れず、カードの中が送れる。
  expect(await page.locator(".entry").evaluate((entry) => entry.scrollHeight <= entry.clientHeight)).toBe(true);
  expect(await card.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  const submit = (await page.getByRole("button", { name: "作成" }).boundingBox())!;
  expect(submit.y + submit.height).toBeLessThanOrEqual(800);
});

test("ロックの画面では、「パスフレーズを忘れたとき」をボタンの上に置き、ボタンの行をカードの下の端に置く", async ({ page }) => {
  await startLocalVault(page);
  await createNoteButton(page).waitFor();
  await page.keyboard.press("Control+l");
  await expect(page.getByRole("heading", { name: "ロックを解除" })).toBeVisible();
  const forgot = (await page.getByText("パスフレーズを忘れたとき").boundingBox())!;
  const unlock = (await page.getByRole("button", { name: "解除" }).boundingBox())!;
  expect(forgot.y).toBeLessThan(unlock.y);
  const card = (await page.locator(".entry-card").boundingBox())!;
  const actions = (await page.locator(".entry-card > .form-actions").boundingBox())!;
  expect(Math.round(actions.y + actions.height)).toBe(Math.round(card.y + card.height - 1));
  await page.getByLabel("パスフレーズ", { exact: true }).fill(PASSPHRASE);
  await page.getByRole("button", { name: "解除" }).click();
  await expect(createNoteButton(page)).toBeVisible();
});

test("ロックの画面では、パスフレーズを打って Enter で解除でき、「このデバイスのデータを削除」は押されない", async ({ page }) => {
  await startLocalVault(page);
  await createNoteButton(page).waitFor();
  await page.keyboard.press("Control+l");
  await page.getByLabel("パスフレーズ", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("パスフレーズ", { exact: true }).press("Enter");
  await expect(createNoteButton(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const [screen, viewport] of [["スマホ", PHONE_VIEWPORT], ["PC", DESKTOP_VIEWPORT]] as const) {
  test(`${screen}のロックの画面では、カードを画面の縦の真ん中に置く`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await startLocalVault(page);
    await createNoteButton(page).first().waitFor();
    await page.reload();
    await expect(page.getByRole("heading", { name: "ロックを解除" })).toBeVisible();
    const card = (await page.locator(".entry-card").boundingBox())!;
    expect(Math.abs(card.y + card.height / 2 - viewport.height / 2)).toBeLessThanOrEqual(1);
  });
}

test("Web 版でメモ帳を開くと、保存したメモを自動で消さないようブラウザに頼む", async ({ page }) => {
  await page.addInitScript(() => {
    // 試験の WebKit には navigator.storage が無いので、丸ごと差し替える。
    const storage: Pick<StorageManager, "persisted" | "persist"> = {
      persisted: async () => false,
      persist: async () => {
        document.documentElement.dataset.askedToPersist = "true";
        return true;
      },
    };
    Object.defineProperty(navigator, "storage", { value: storage });
  });
  await startLocalVault(page);
  await expect(page.locator("html")).toHaveAttribute("data-asked-to-persist", "true");
});
