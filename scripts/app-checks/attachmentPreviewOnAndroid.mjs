// Android のエミュレーターに入れたアプリ（デバッグ版）で、添付した動画（MP4）をメモの中で再生でき、
// 文字のファイルの中身を読めるかを確かめる。手で流す確認の道具。
//
// 前提: エミュレーターにデバッグ版の APK（パッケージは com.github.aida0710.sedumnote.debug）を入れ、初回の画面のまま起動しておく。
//   adb shell am start -n com.github.aida0710.sedumnote.debug/com.github.aida0710.sedumnote.MainActivity
//   adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
// 使い方: ANDROID_HOME=... node scripts/app-checks/attachmentPreviewOnAndroid.mjs <画像を置くフォルダ> <添付する MP4 のファイル>

import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { captureScreen as captureDeviceScreen, pause, readWebViewOrigin, tapOnDevice } from "./androidDevice.mjs";
import { PASSPHRASE } from "./checkDevices.mjs";

const [outputDirectory, videoPath] = process.argv.slice(2);
const captureScreen = (name) => captureDeviceScreen(outputDirectory, name);
// 動画を読み込んで、再生が始まるまでの待ち。
const PLAYBACK_WAIT_MILLISECONDS = 3_000;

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
const fileInput = app.locator('input[type="file"]:not([accept])').first();

await fileInput.setInputFiles({ name: "一覧.csv", mimeType: "text/csv", buffer: Buffer.from("品名,数量\nりんご,3\n") });
await app.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await tapOnDevice({ locator: app.getByRole("button", { name: "一覧.csvをプレビュー" }), webViewOrigin });
console.log("文字のプレビュー:", JSON.stringify(await app.locator(".attachment-text-preview pre").textContent()));

await fileInput.setInputFiles({ name: "録画.mp4", mimeType: "video/mp4", buffer: readFileSync(videoPath) });
await app.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await tapOnDevice({ locator: app.getByRole("button", { name: "録画.mp4を再生" }), webViewOrigin });
await pause(PLAYBACK_WAIT_MILLISECONDS);
const video = app.locator("video.attachment-video");
console.log("動画の要素:", await video.count(), "再生できないという案内:", await app.getByText("この動画は、この環境では再生できません").count());
if ((await video.count()) === 1) {
  console.log("動画の大きさと再生位置:", await video.evaluate((element) => ({ width: element.videoWidth, height: element.videoHeight, currentTime: element.currentTime })));
}
captureScreen("android-attachment-preview");
await browser.close();
