import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { createNoteButton, createNoteOnDesktop, insertBodyHtml, insertFromSlashMenu, openSettingsPage, startLocalVault } from "./devices";

// 写真の代わりの、細かいむらのある大きな画像を作る。
async function largePhoto(page: Page, width: number, height: number): Promise<Buffer> {
  const dataUrl = await page.evaluate(({ width: canvasWidth, height: canvasHeight }) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const context = canvas.getContext("2d")!;
    // 色の帯の上に細かいむらを載せる（べた塗りだと、縮めてもファイルが小さくならない）。
    const pixels = context.createImageData(canvasWidth, canvasHeight);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const pixel = index / 4;
      const shade = ((pixel % canvasWidth) / canvasWidth) * 200 + Math.random() * 55;
      pixels.data[index] = shade;
      pixels.data[index + 1] = 255 - shade;
      pixels.data[index + 2] = (Math.floor(pixel / canvasWidth) / canvasHeight) * 255;
      pixels.data[index + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.95);
  }, { width, height });
  return Buffer.from(dataUrl.split(",")[1]!, "base64");
}

async function openNewNote(page: Page): Promise<void> {
  await startLocalVault(page);
  await createNoteOnDesktop(page, "写真のメモ");
}

const POSITION_TOLERANCE_PIXELS = 4;
// ピンチは、動かすたびにスクロールの位置が px に丸まり、その分が積もるので、1 回の拡大より広く許す（CI で 5.8px ずれた）。
// 中心を保てていなければ、写真が広がった分（700px ほど）の 3 割、200px ほどずれるので、この広さでも見分けられる。
const PINCH_POSITION_TOLERANCE_PIXELS = 12;

const attachedImageWidth = (page: Page) => page.locator(".attachment-image img").evaluate((image: HTMLImageElement) => image.naturalWidth);

test("写真は既定では元のまま貼り、「縮小して挿入」にすると長い辺を 2048px まで縮める", async ({ page }) => {
  await openNewNote(page);
  const photo = await largePhoto(page, 4000, 3000);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: photo });
  // 写真の要素は、読み込みが終わる前から見えている（その間の naturalWidth は 0）。読み込みが終わるまで待って比べる。
  await expect.poll(() => attachedImageWidth(page)).toBe(4000);

  await openSettingsPage(page, "一般");
  await page.getByLabel("画像を挿入するとき").selectOption("reduced");
  await createNoteButton(page).click();
  await page.getByPlaceholder("タイトル").fill("小さくした写真");
  await page.getByPlaceholder("タイトル").press("Enter");
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0002.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect.poll(() => attachedImageWidth(page)).toBe(2048);
  await expect(page.locator(".attachment-image")).toContainText("IMG_0002.jpg");
});

test("貼った写真は、右上のボタンから同じ中身のファイルとして保存できる", async ({ page }) => {
  await openNewNote(page);
  const photo = await largePhoto(page, 800, 600);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0003.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect.poll(() => attachedImageWidth(page)).toBe(800);

  const saveButton = page.getByRole("button", { name: "IMG_0003.jpgを保存" });
  // ボタンは、写真にポインターを乗せると出る。
  await expect(page.locator(".image-actions")).toHaveCSS("opacity", "0");
  await page.locator(".attachment-image img").hover();
  await expect(page.locator(".image-actions")).toHaveCSS("opacity", "1");
  const download = page.waitForEvent("download");
  await saveButton.click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe("IMG_0003.jpg");
  expect(await readFile(await saved.path())).toEqual(photo);
});

test("貼った写真は、右上のボタンから画面いっぱいに出せる。画面より大きい写真は、押すと原寸になる", async ({ page }) => {
  await openNewNote(page);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0004.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 3000, 2000) });
  await expect.poll(() => attachedImageWidth(page)).toBe(3000);
  const shownWidthInNote = (await page.locator(".attachment-image img").boundingBox())!.width;

  await page.locator(".attachment-image img").hover();
  await page.getByRole("button", { name: "IMG_0004.jpgを拡大" }).click();
  const viewer = page.getByRole("dialog", { name: "IMG_0004.jpgを拡大" });
  const enlarged = viewer.getByRole("img");
  // 画面に収まる大きさで、本文の中より大きく出る。
  await expect.poll(async () => (await enlarged.boundingBox())!.width).toBeGreaterThan(shownWidthInNote);
  expect((await enlarged.boundingBox())!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  await enlarged.click();
  await expect.poll(async () => (await enlarged.boundingBox())!.width).toBe(3000);
  await enlarged.click();
  await expect.poll(async () => (await enlarged.boundingBox())!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  // Escape が本文に届いて、選んでいた写真が消えたりしていない。
  await expect(page.locator(".attachment-image img")).toBeVisible();
});

test("縦長の写真を拡大すると、縦横の比を保ったまま画面の高さに収まり、押すと原寸になる", async ({ page }) => {
  await openNewNote(page);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0005.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 2000, 3000) });
  await expect.poll(() => attachedImageWidth(page)).toBe(2000);
  await page.locator(".attachment-image img").hover();
  await page.getByRole("button", { name: "IMG_0005.jpgを拡大" }).click();
  const enlarged = page.getByRole("dialog", { name: "IMG_0005.jpgを拡大" }).getByRole("img");

  const viewport = page.viewportSize()!;
  await expect.poll(async () => (await enlarged.boundingBox())!.height).toBeLessThanOrEqual(viewport.height);
  const fitted = (await enlarged.boundingBox())!;
  expect(fitted.height).toBeGreaterThan(viewport.height * 0.8);
  expect(fitted.width / fitted.height).toBeCloseTo(2000 / 3000, 2);

  await enlarged.click();
  await expect.poll(async () => (await enlarged.boundingBox())!.height).toBe(3000);
  expect((await enlarged.boundingBox())!.width).toBe(2000);
});

test("写真のダブルクリックでも拡大でき、拡大したまま前後の写真へ送って、出している写真を保存できる", async ({ page }) => {
  await openNewNote(page);
  const input = page.locator('input[type="file"][accept="image/*"]:not([capture])');
  const second = await largePhoto(page, 640, 480);
  await input.setInputFiles({ name: "first.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 800, 600) });
  await expect(page.locator(".attachment-image img")).toHaveCount(1);
  await input.setInputFiles({ name: "second.jpg", mimeType: "image/jpeg", buffer: second });
  await expect(page.locator(".attachment-image img")).toHaveCount(2);

  await page.locator(".attachment-image img").first().dblclick();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByRole("img")).toHaveAttribute("alt", "first.jpg");
  await expect(viewer).toContainText("1 / 2");
  await expect(viewer.getByRole("button", { name: "前の画像" })).toHaveCount(0);

  await viewer.getByRole("button", { name: "次の画像" }).click();
  await expect(viewer.getByRole("img")).toHaveAttribute("alt", "second.jpg");
  await expect(viewer).toContainText("2 / 2");
  const download = page.waitForEvent("download");
  await viewer.getByRole("button", { name: "second.jpgを保存" }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe("second.jpg");
  expect(await readFile(await saved.path())).toEqual(second);

  await page.keyboard.press("ArrowLeft");
  await expect(viewer.getByRole("img")).toHaveAttribute("alt", "first.jpg");
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByRole("img")).toHaveAttribute("alt", "second.jpg");
});

test("原寸にすると、押した所が同じ位置に残る", async ({ page }) => {
  await openNewNote(page);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0006.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 4000, 3000) });
  await expect.poll(() => attachedImageWidth(page)).toBe(4000);
  await page.locator(".attachment-image img").dblclick();
  const enlarged = page.getByRole("dialog").getByRole("img");
  await expect(enlarged).toHaveClass("can-toggle-size");
  const fitted = (await enlarged.boundingBox())!;
  // 写真の右下寄り（横 80%、縦 70%）を押す。
  const pressed = { x: fitted.x + fitted.width * 0.8, y: fitted.y + fitted.height * 0.7 };
  await page.mouse.click(pressed.x, pressed.y);
  await expect.poll(async () => (await enlarged.boundingBox())!.width).toBe(4000);
  const actual = (await enlarged.boundingBox())!;
  // スクロールの位置は px に丸まり、スクロールバーの分だけ台が狭くなるので、数 px のずれは許す。
  expect(Math.abs(actual.x + 4000 * 0.8 - pressed.x)).toBeLessThanOrEqual(POSITION_TOLERANCE_PIXELS);
  expect(Math.abs(actual.y + 3000 * 0.7 - pressed.y)).toBeLessThanOrEqual(POSITION_TOLERANCE_PIXELS);
});

test("拡大した表示では、Ctrl＋ホイールで、ポインターの所を中心に拡大・縮小できる", async ({ page }) => {
  await openNewNote(page);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0008.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 4000, 3000) });
  await expect.poll(() => attachedImageWidth(page)).toBe(4000);
  await page.locator(".attachment-image img").dblclick();
  const enlarged = page.getByRole("dialog").getByRole("img");
  await expect(enlarged).toHaveClass("can-toggle-size");
  const fitted = (await enlarged.boundingBox())!;
  const pointer = { x: fitted.x + fitted.width * 0.25, y: fitted.y + fitted.height * 0.5 };
  await page.mouse.move(pointer.x, pointer.y);

  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await enlarged.boundingBox())!.width).toBeGreaterThan(fitted.width * 1.5);
  const zoomed = (await enlarged.boundingBox())!;
  expect(Math.abs(zoomed.x + zoomed.width * 0.25 - pointer.x)).toBeLessThanOrEqual(POSITION_TOLERANCE_PIXELS);
  expect(Math.abs(zoomed.y + zoomed.height * 0.5 - pointer.y)).toBeLessThanOrEqual(POSITION_TOLERANCE_PIXELS);

  // 画面に収めた大きさより小さくはならない。
  await page.mouse.wheel(0, 2000);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await enlarged.boundingBox())!.width).toBe(fitted.width);
});

test("拡大した表示では、指 2 本のピンチで拡大できる", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "指 2 本のタッチは、Chromium の DevTools の口からしか送れない");
  const page = await (await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })).newPage();
  await startLocalVault(page);
  await page.getByRole("button", { name: "メモを作成" }).first().click();
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').first().setInputFiles({ name: "IMG_0009.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 1600, 1200) });
  await expect.poll(() => attachedImageWidth(page)).toBe(1600);
  await page.locator(".attachment-image img").tap();
  await page.getByRole("button", { name: "IMG_0009.jpgを拡大" }).tap();
  const enlarged = page.getByRole("dialog").getByRole("img");
  await expect(enlarged).toHaveClass("can-toggle-size");
  const fitted = (await enlarged.boundingBox())!;

  const devTools = await page.context().newCDPSession(page);
  // 画面の (x, y) を中心に、左右に spread ずつ離した 2 本の指。
  const fingersAround = (point: { x: number; y: number }, spread: number) => [{ x: point.x - spread, y: point.y, id: 0 }, { x: point.x + spread, y: point.y, id: 1 }];
  const sendTouch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: Array<{ x: number; y: number; id: number }>) =>
    devTools.send("Input.dispatchTouchEvent", { type, touchPoints });
  const widthOfEnlarged = async () => (await enlarged.boundingBox())!.width;

  // 写真の中央から外れた所（横 30%、縦 40%）で、指の間を 3 倍に開く。動かすたびの描画を待たずに、続けて送る。
  const firstCenter = { x: fitted.x + fitted.width * 0.3, y: fitted.y + fitted.height * 0.4 };
  await sendTouch("touchStart", fingersAround(firstCenter, 30));
  await Promise.all([40, 50, 60, 70, 80, 90].map((spread) => sendTouch("touchMove", fingersAround(firstCenter, spread))));
  await sendTouch("touchEnd", []);
  await expect.poll(widthOfEnlarged).toBeGreaterThan(fitted.width * 2.8);
  expect(await widthOfEnlarged()).toBeLessThan(fitted.width * 3.2);
  const zoomed = (await enlarged.boundingBox())!;
  // 横は、指の間の所が同じ位置に残る。縦は、写真が台の高さより低い間は台の中央に置くので、その間の分だけずれる。
  expect(Math.abs(zoomed.x + zoomed.width * 0.3 - firstCenter.x)).toBeLessThanOrEqual(PINCH_POSITION_TOLERANCE_PIXELS);

  // 拡大した（スクロールできる）状態から、指を 1 本ずつ置いて、さらに開く。
  const secondCenter = { x: 200, y: 420 };
  const [firstFinger, secondFinger] = fingersAround(secondCenter, 50);
  await sendTouch("touchStart", [firstFinger!]);
  await sendTouch("touchStart", [firstFinger!, secondFinger!]);
  await sendTouch("touchMove", fingersAround(secondCenter, 60));
  await sendTouch("touchMove", fingersAround(secondCenter, 75));
  await sendTouch("touchEnd", []);
  await expect.poll(widthOfEnlarged).toBeGreaterThan(zoomed.width * 1.4);

  // 指を閉じていくと、画面に収めた大きさで止まる。
  await sendTouch("touchStart", fingersAround(secondCenter, 150));
  for (const spread of [100, 60, 30, 10]) {
    await sendTouch("touchMove", fingersAround(secondCenter, spread));
  }
  await sendTouch("touchEnd", []);
  await expect.poll(widthOfEnlarged).toBe(fitted.width);
});

test("読み込めた写真の名前のラベルは、ポインターを乗せたときだけ出る", async ({ page }) => {
  await openNewNote(page);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0007.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 800, 600) });
  await expect.poll(() => attachedImageWidth(page)).toBe(800);
  // 貼った直後は、カーソルが次の段落に移っていて、写真は選ばれていない。
  await page.mouse.move(0, 0);
  const label = page.locator(".attachment-image .file-name");
  await expect(label).toHaveCSS("opacity", "0");
  await page.locator(".attachment-image img").hover();
  await expect(label).toHaveCSS("opacity", "1");
});

test("「毎回確認」では、小さくするか元のままかを選べる。もう小さい写真は縮めない", async ({ page }) => {
  await openNewNote(page);
  await openSettingsPage(page, "一般");
  await page.getByLabel("画像を挿入するとき").selectOption("ask");
  await page.getByRole("tab", { name: "写真のメモ" }).click();

  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "big.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 3000, 2000) });
  const question = page.getByRole("dialog");
  await expect(question).toContainText("画像を縮小して挿入しますか");
  await question.getByRole("button", { name: "元のサイズ" }).click();
  await expect.poll(() => attachedImageWidth(page)).toBe(3000);

  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "small.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 800, 600) });
  await page.getByRole("dialog").getByRole("button", { name: "縮小" }).click();
  await expect(page.locator(".attachment-image img")).toHaveCount(2);
  await expect.poll(() => page.locator(".attachment-image img").last().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(800);
});

test("印刷では、開いているメモの本文だけを、明るい色で出す", async ({ page }) => {
  await openNewNote(page);
  await page.keyboard.type("印刷する本文");
  await openSettingsPage(page, "外観");
  await page.getByRole("radio", { name: "ミッドナイト" }).click();
  await page.getByRole("tab", { name: "写真のメモ" }).click();

  await page.evaluate(() => { window.print = () => { (window as unknown as { printed: boolean }).printed = true; }; });
  await page.getByRole("button", { name: "その他の操作" }).click();
  await page.getByRole("menuitem", { name: "印刷・PDFで保存" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed?: boolean }).printed)).toBe(true);

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.locator(".editor-bar")).toBeHidden();
  await expect(page.locator(".ProseMirror")).toBeVisible();
  // 暗いテーマのままでも、紙には黒い文字で出る。
  await expect(page.locator(".ProseMirror")).toHaveCSS("color", "rgb(31, 35, 40)");
});

test("印刷では、段組みも紙の幅からはみ出さない", async ({ page }) => {
  await openNewNote(page);
  await insertFromSlashMenu(page, "dangumi", "2段組み");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".ProseMirror .columns")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("まだ届いていない写真と音声は、届いていないことと「再読み込み」を出す", async ({ page }) => {
  await openNewNote(page);
  const missingId = "f".repeat(32);
  await page.evaluate((attachmentId) => {
    const body = document.querySelector(".ProseMirror") as HTMLElement & { editor: { commands: { insertContent: (content: unknown) => boolean } } };
    body.editor.commands.insertContent([
      { type: "attachmentImage", attrs: { attachmentId, fileName: "届いていない.png", mimeType: "image/png" } },
      { type: "attachmentFile", attrs: { attachmentId, fileName: "届いていない.m4a", mimeType: "audio/mp4", byteLength: 1000 } },
    ]);
  }, missingId);
  const image = page.locator(".attachment-image");
  await expect(image.getByRole("status")).toContainText("まだこのデバイスに届いていません");
  await expect(image.getByRole("button", { name: "再読み込み" })).toBeVisible();
  await image.getByRole("button", { name: "再読み込み" }).click();
  await expect(image.getByRole("status")).toContainText("まだこのデバイスに届いていません");

  await page.getByRole("button", { name: "届いていない.m4aを再生" }).click();
  const audio = page.locator(".attachment-file");
  await expect(audio.getByRole("status")).toContainText("まだこのデバイスに届いていません");
  await expect(audio.getByRole("button", { name: "再読み込み" })).toBeVisible();
});

// 計算した色（rgb(...)）と白い紙のコントラスト比。
function contrastWithWhitePaper(rgb: string): number {
  const [red, green, blue] = (rgb.match(/\d+/g) ?? []).map(Number).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * (red ?? 0) + 0.7152 * (green ?? 0) + 0.0722 * (blue ?? 0);
  return 1.05 / (luminance + 0.05);
}

test("暗いテーマから印刷しても、コードの色と本文の文字色は白い紙の上で読める", async ({ page }) => {
  await openNewNote(page);
  await insertBodyHtml(page, '<pre><code class="language-js">const name = "sedum"; const count = 42;</code></pre><p><span data-text-color="yellow">黄色の文字</span></p>');
  await openSettingsPage(page, "外観");
  await page.getByRole("radio", { name: "ダーク", exact: true }).click();
  await page.getByRole("tab", { name: "写真のメモ" }).click();
  await page.emulateMedia({ media: "print" });
  for (const selector of [".ProseMirror pre .hljs-string", ".ProseMirror pre .hljs-number", ".ProseMirror [data-text-color]"]) {
    const color = await page.locator(selector).first().evaluate((element) => getComputedStyle(element).color);
    expect(contrastWithWhitePaper(color), selector).toBeGreaterThanOrEqual(4.5);
  }
});

test("写真を貼ったあと、本文を打っても写真の幅を変えても、写真を読み込み直さない", async ({ page }) => {
  await openNewNote(page);
  await page.locator('input[type="file"][accept="image/*"]:not([capture])').setInputFiles({ name: "IMG_0003.jpg", mimeType: "image/jpeg", buffer: await largePhoto(page, 1600, 1200) });
  const image = page.locator(".attachment-image img");
  await expect.poll(() => attachedImageWidth(page)).toBe(1600);
  const firstUrl = await image.getAttribute("src");

  await page.locator(".ProseMirror").press("End");
  await page.keyboard.type("写真の下に書く");
  // 打った内容が保存され、メモの一覧が新しくなるまで待つ。
  await expect(page.getByRole("button", { name: /写真の下に書く|写真のメモ/ }).first()).toBeVisible();
  const handle = page.getByRole("button", { name: "画像のサイズを変更" });
  const handleBox = (await handle.boundingBox())!;
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x - 100, handleBox.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.style.width)).not.toBe("");
  // 保存（150ms の待ちのあと）が済み、画面が描き直されるまでの時間を置いてから比べる。
  await page.waitForTimeout(600);
  expect(await image.getAttribute("src")).toBe(firstUrl);
});
