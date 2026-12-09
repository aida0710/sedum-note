// Android のエミュレーターに入れたアプリ（デバッグ版）で、貼った写真の長押しからメニューが開き、名前を変えられ、
// 写真をクリップボードにコピーできるかを確かめる。
// 手で流す確認の道具。
//
// 前提: エミュレーターにデバッグ版の APK（パッケージは com.github.aida0710.sedumnote.debug）を入れ、初回の画面のまま起動しておく。
//   adb shell am start -n com.github.aida0710.sedumnote.debug/com.github.aida0710.sedumnote.MainActivity
//   adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
// 使い方: ANDROID_HOME=... node scripts/app-checks/attachmentMenuOnAndroid.mjs <画像を置くフォルダ> <貼る写真のファイル>

import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { captureScreen as captureDeviceScreen, devicePointOf, pause, readWebViewOrigin, shell, tapOnDevice } from "./androidDevice.mjs";
import { PASSPHRASE } from "./checkDevices.mjs";

const [outputDirectory, photoPath] = process.argv.slice(2);
const captureScreen = (name) => captureDeviceScreen(outputDirectory, name);
const PHOTO_NAME = "menu-check.png";
// 長押しと見なされるまで、指を置いておく時間。
const LONG_PRESS_MILLISECONDS = 900;
// 画面の動き（メニューとダイアログの出入り）が落ち着くまでの待ち。
const SETTLE_MILLISECONDS = 800;

const webViewOrigin = await readWebViewOrigin();
// 標準の設定（画面の大きさなど）を WebView に押し付けないよう noDefaults を付ける。
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333", { noDefaults: true });
const app = browser.contexts()[0].pages()[0];
app.setDefaultTimeout(30_000);

// エミュレーターのアプリは英語の画面になるので、日本語にする。
await app.evaluate(`localStorage.setItem("sedum-note:devicePreferences", JSON.stringify({ language: "ja", checkForUpdates: false }))`);
await app.reload();
await app.getByLabel("パスフレーズ", { exact: true }).fill(PASSPHRASE);
await app.getByLabel("パスフレーズ（確認）").fill(PASSPHRASE);
await app.getByRole("button", { name: "作成" }).click();
await app.getByRole("button", { name: "メモを作成" }).first().click();
await app.locator('input[type="file"][accept="image/*"]:not([capture])').first().setInputFiles({ name: PHOTO_NAME, mimeType: "image/png", buffer: readFileSync(photoPath) });
const image = app.locator(".attachment-image img");
await image.waitFor();
// キーボードが出ていると、写真の位置が動くので、閉じてから押す。
await app.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await pause(SETTLE_MILLISECONDS);

// 動かさない swipe（始点と終点が同じ）で、長押しを送る。
const imagePoint = await devicePointOf({ locator: image, webViewOrigin });
shell("input", "swipe", String(imagePoint.x), String(imagePoint.y), String(imagePoint.x), String(imagePoint.y), String(LONG_PRESS_MILLISECONDS));
await pause(SETTLE_MILLISECONDS);
const menu = app.getByRole("menu");
console.log("長押しでメニューが開いた:", (await menu.count()) === 1);
console.log("メニューの項目:", await menu.getByRole("menuitem").allTextContents());
captureScreen("android-attachment-menu");

await tapOnDevice({ locator: menu.getByRole("menuitem", { name: "名前を変更" }), webViewOrigin });
const nameInput = app.getByRole("dialog", { name: "名前を変更" }).getByLabel("ファイルの名前");
await nameInput.fill("長押しで変えた名前");
await pause(SETTLE_MILLISECONDS);
captureScreen("android-attachment-rename");
await app.getByRole("dialog", { name: "名前を変更" }).getByRole("button", { name: "適用" }).click();
await pause(SETTLE_MILLISECONDS);
console.log("変えたあとの名前:", await app.locator(".attachment-image .file-name").textContent());
// もう一度長押しして、コピーする。
const renamedImagePoint = await devicePointOf({ locator: image, webViewOrigin });
shell("input", "swipe", String(renamedImagePoint.x), String(renamedImagePoint.y), String(renamedImagePoint.x), String(renamedImagePoint.y), String(LONG_PRESS_MILLISECONDS));
await pause(SETTLE_MILLISECONDS);
await tapOnDevice({ locator: menu.getByRole("menuitem", { name: "コピー" }), webViewOrigin });
await pause(SETTLE_MILLISECONDS);
console.log("コピーのあとの知らせ:", await app.getByRole("status").allTextContents());
captureScreen("android-attachment-copied");
await browser.close();
