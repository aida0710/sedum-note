// Android のエミュレーターに入れたアプリ（デバッグ版）で、貼った写真を大きく出すダイアログを確かめる:
// ダブルタップで開く、ピンチで写真だけが拡大する（ページごと拡大しない）、端末の「戻る」で閉じる。手で流す確認の道具。
//
// 前提: エミュレーターにデバッグ版の APK（パッケージは com.github.aida0710.sedumnote.debug）を入れ、初回の画面のまま起動しておく。
//   adb shell am start -n com.github.aida0710.sedumnote.debug/com.github.aida0710.sedumnote.MainActivity
//   adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
// 使い方: ANDROID_HOME=... node scripts/app-checks/imageViewerOnAndroid.mjs <画像を置くフォルダ> <貼る写真のファイル>

import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { captureScreen as captureDeviceScreen, devicePointOf, pause, readWebViewOrigin, shell, tapOnDevice } from "./androidDevice.mjs";
import { PASSPHRASE } from "./checkDevices.mjs";

const [outputDirectory, photoPath] = process.argv.slice(2);
const captureScreen = (name) => captureDeviceScreen(outputDirectory, name);
const PHOTO_NAME = "viewer-check.png";
// 画面の動き（ダイアログの出入り、拡大のあとの描き直し）が落ち着くまでの待ち。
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

const viewer = app.getByRole("dialog");
const enlarged = viewer.getByRole("img");

// 1. ダブルタップで開くか。
const imagePoint = await devicePointOf({ locator: image, webViewOrigin });
shell("input", "tap", String(imagePoint.x), String(imagePoint.y));
shell("input", "tap", String(imagePoint.x), String(imagePoint.y));
await pause(SETTLE_MILLISECONDS);
console.log("ダブルタップで開いた:", (await viewer.count()) === 1);
if ((await viewer.count()) === 0) {
  await tapOnDevice({ locator: image, webViewOrigin });
  await tapOnDevice({ locator: app.getByRole("button", { name: `${PHOTO_NAME}を拡大` }), webViewOrigin });
}
await enlarged.waitFor();
await pause(SETTLE_MILLISECONDS);
captureScreen("android-viewer-fit");

// 2. ピンチ（指 2 本のタッチは、DevTools の口から送る）で、写真だけが拡大するか。
const fitted = await enlarged.boundingBox();
const center = { x: fitted.x + fitted.width / 2, y: fitted.y + fitted.height / 2 };
const fingersAround = (spread) => [{ x: center.x - spread, y: center.y, id: 0 }, { x: center.x + spread, y: center.y, id: 1 }];
const devTools = await app.context().newCDPSession(app);
await devTools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingersAround(30) });
for (const spread of [45, 60, 75, 90]) {
  await devTools.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingersAround(spread) });
}
await devTools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
await pause(SETTLE_MILLISECONDS);
console.log("ピンチの前の写真の幅:", fitted.width, "あと:", (await enlarged.boundingBox()).width);
console.log("ページの拡大率（1 のままなら、ページごと拡大していない）:", await app.evaluate(() => window.visualViewport.scale));
captureScreen("android-viewer-pinched");

// 3. 端末の「戻る」で、ダイアログだけが閉じる（メモは開いたまま）か。
shell("input", "keyevent", "KEYCODE_BACK");
await pause(SETTLE_MILLISECONDS);
console.log("「戻る」でダイアログが閉じた:", (await viewer.count()) === 0, "メモの写真は出たまま:", await image.isVisible());
captureScreen("android-viewer-closed");
await browser.close();
