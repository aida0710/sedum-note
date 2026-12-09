import { expect, type Page, test } from "@playwright/test";
import { createNoteOnDesktop, startLocalVault } from "./devices";

const ONE_PIXEL_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function openNoteWithImage(page: Page, fileName: string): Promise<void> {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "添付のメモ");
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: fileName, mimeType: "image/png", buffer: Buffer.from(ONE_PIXEL_PNG_BASE64, "base64") });
  await expect(page.locator(".attachment-image img")).toBeVisible();
}

const menuItemNames = (page: Page) => page.getByRole("menu").getByRole("menuitem").allTextContents();

test("写真を右クリックすると、拡大・保存・コピー・名前の変更・削除のメニューが、押した所に開く", async ({ page }) => {
  await openNoteWithImage(page, "image.png");
  const image = page.locator(".attachment-image");
  const box = (await image.boundingBox())!;
  const pressed = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.click(pressed.x, pressed.y, { button: "right" });
  expect(await menuItemNames(page)).toEqual(["拡大", "保存", "コピー", "名前を変更", "削除"]);
  expect(await page.getByRole("menu").getByRole("menuitemradio").allTextContents()).toEqual(["左寄せ", "中央", "右寄せ"]);
  const menu = (await page.getByRole("menu").boundingBox())!;
  expect(Math.abs(menu.x - pressed.x)).toBeLessThanOrEqual(8);
  expect(menu.y - pressed.y).toBeGreaterThanOrEqual(0);
  expect(menu.y - pressed.y).toBeLessThanOrEqual(8);

  await page.getByRole("menuitem", { name: "拡大" }).click();
  await expect(page.getByRole("dialog", { name: "image.pngを拡大" })).toBeVisible();
});

test("写真の名前を変えると、ラベルと保存の名前が変わる。拡張子を消して入力しても、元の拡張子が付く", async ({ page }) => {
  await openNoteWithImage(page, "image.png");
  await page.locator(".attachment-image").click({ button: "right" });
  await page.getByRole("menuitem", { name: "名前を変更" }).click();
  const prompt = page.getByRole("dialog", { name: "名前を変更" });
  await expect(prompt.getByLabel("ファイルの名前")).toHaveValue("image.png");

  await prompt.getByLabel("ファイルの名前").fill("2026/構成図");
  await prompt.getByRole("button", { name: "適用" }).click();
  await expect(prompt).toContainText("名前に「/」と「\\」は使えません。");

  await prompt.getByLabel("ファイルの名前").fill("構成図");
  await prompt.getByRole("button", { name: "適用" }).click();
  await expect(page.locator(".attachment-image .file-name")).toHaveText("構成図.png");

  await page.locator(".attachment-image").click({ button: "right" });
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "保存" }).click();
  expect((await download).suggestedFilename()).toBe("構成図.png");
});

test("右クリックのメニューの「削除」で、写真が本文から消え、続けて本文を打てる", async ({ page }) => {
  await openNoteWithImage(page, "image.png");
  await page.locator(".attachment-image").click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除" }).click();
  await expect(page.locator(".attachment-image")).toHaveCount(0);
  await page.keyboard.type("消したあと");
  await expect(page.locator(".ProseMirror")).toContainText("消したあと");
});

test("ファイルの添付も、右クリックのメニューから名前を変えて保存できる", async ({ page }) => {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "添付のメモ");
  await page.locator('input[type="file"]:not([accept])').setInputFiles({ name: "memo.txt", mimeType: "text/plain", buffer: Buffer.from("中身") });
  const file = page.locator(".attachment-file");
  await expect(file).toContainText("memo.txt");
  await file.click({ button: "right" });
  expect(await menuItemNames(page)).toEqual(["保存", "名前を変更", "削除"]);
  await page.getByRole("menuitem", { name: "名前を変更" }).click();
  await page.getByRole("dialog", { name: "名前を変更" }).getByLabel("ファイルの名前").fill("議事録.txt");
  await page.getByRole("dialog", { name: "名前を変更" }).getByRole("button", { name: "適用" }).click();
  await expect(file).toContainText("議事録.txt");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "議事録.txtを保存" }).click();
  expect((await download).suggestedFilename()).toBe("議事録.txt");
});

test("ゴミ箱の中のメモでは、配置・名前の変更・削除は出ない", async ({ page }) => {
  await openNoteWithImage(page, "image.png");
  await page.evaluate(() => document.querySelector<HTMLElement>(".ProseMirror")!.blur());
  await page.getByRole("button", { name: /その他|メニュー|操作/ }).last().click();
  await page.getByRole("menuitem", { name: "ゴミ箱に移動" }).click();
  await page.getByRole("button", { name: "ゴミ箱" }).click();
  await page.getByText("添付のメモ").last().click();
  await expect(page.locator(".attachment-image img")).toBeVisible();
  await page.locator(".attachment-image").click({ button: "right" });
  expect(await menuItemNames(page)).toEqual(["拡大", "保存", "コピー"]);
  await expect(page.getByRole("menu").getByRole("menuitemradio")).toHaveCount(0);
});

test("右クリックのメニューの「コピー」で、JPEG の写真が PNG としてクリップボードに入る", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "クリップボードの許可を試験から与えて読み返せるのは Chromium だけ");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await startLocalVault(page);
  await createNoteOnDesktop(page, "添付のメモ");
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 80;
    const context2d = canvas.getContext("2d")!;
    context2d.fillStyle = "#3a7d5c";
    context2d.fillRect(0, 0, 120, 80);
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpeg.split(",")[1]!, "base64") });
  await expect(page.locator(".attachment-image img")).toBeVisible();

  await page.locator(".attachment-image").click({ button: "right" });
  await page.getByRole("menuitem", { name: "コピー" }).click();
  await expect(page.getByRole("status").filter({ hasText: "画像をコピーしました" })).toBeVisible();
  const copied = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const bitmap = await createImageBitmap(await item!.getType("image/png"));
    return { types: item!.types, width: bitmap.width, height: bitmap.height };
  });
  expect(copied).toEqual({ types: ["image/png"], width: 120, height: 80 });
});

test("写真を左寄せ・右寄せにでき、右寄せの写真は左下の持ち手で、右の端を動かさずに幅を変えられる", async ({ page }) => {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "添付のメモ");
  const photo = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 200;
    const context2d = canvas.getContext("2d")!;
    context2d.fillStyle = "#3d7fd6";
    context2d.fillRect(0, 0, 300, 200);
    return canvas.toDataURL("image/png");
  });
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "小.png", mimeType: "image/png", buffer: Buffer.from(photo.split(",")[1]!, "base64") });
  const image = page.locator(".attachment-image img");
  await expect.poll(async () => Math.round((await image.boundingBox())?.width ?? 0)).toBe(300);
  // 写真の入っている列（本文）の左右の端。
  const column = (await page.locator(".ProseMirror").boundingBox())!;
  const columnPadding = await page.locator(".ProseMirror").evaluate((body) => ({ left: parseFloat(getComputedStyle(body).paddingLeft), right: parseFloat(getComputedStyle(body).paddingRight) }));
  const columnLeft = column.x + columnPadding.left;
  const columnRight = column.x + column.width - columnPadding.right;
  const chooseAlignment = async (name: string) => {
    await page.locator(".attachment-image").click({ button: "right" });
    await page.getByRole("menuitemradio", { name }).click();
  };

  // 既定は中央。
  const centered = (await image.boundingBox())!;
  expect(Math.abs(centered.x + centered.width / 2 - (columnLeft + columnRight) / 2)).toBeLessThanOrEqual(1);
  await page.locator(".attachment-image").click({ button: "right" });
  await expect(page.getByRole("menuitemradio", { name: "中央" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "左寄せ" }).click();
  await expect.poll(async () => Math.abs((await image.boundingBox())!.x - columnLeft)).toBeLessThanOrEqual(1);

  await chooseAlignment("右寄せ");
  await expect.poll(async () => { const box = (await image.boundingBox())!; return Math.abs(box.x + box.width - columnRight); }).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => {
    const body = document.querySelector(".ProseMirror") as HTMLElement & { editor: { getJSON: () => { content: Array<{ type: string; attrs?: { align?: string } }> } } };
    return body.editor.getJSON().content.find((block) => block.type === "attachmentImage")?.attrs?.align;
  })).toBe("right");

  // 右寄せの写真の持ち手は左下にあり、左へ 60px 動かすと、右の端はそのままで幅が 60px 広がる。
  await image.hover();
  const handle = page.getByRole("button", { name: /画像のサイズを変更/ });
  await handle.hover();
  const handleBox = (await handle.boundingBox())!;
  const imageBox = (await image.boundingBox())!;
  expect(handleBox.x - imageBox.x).toBeGreaterThanOrEqual(0);
  expect(handleBox.x - imageBox.x).toBeLessThanOrEqual(10);
  const grab = { x: handleBox.x + handleBox.width / 2, y: handleBox.y + handleBox.height / 2 };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x - 60, grab.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await image.boundingBox())?.width ?? 0)).toBe(360);
  const resized = (await image.boundingBox())!;
  expect(Math.abs(resized.x + resized.width - columnRight)).toBeLessThanOrEqual(1);
});
