// Android のエミュレーターに入れたアプリ（デバッグ版）で、貼った写真をタップして保存のボタンを出し、
// OS の保存の画面からファイルに書けるかを確かめる。手で流す確認の道具。
//
// 前提: エミュレーターにデバッグ版の APK（パッケージは com.github.aida0710.sedumnote.debug）を入れ、初回の画面のまま起動しておく。
//   adb shell am start -n com.github.aida0710.sedumnote.debug/com.github.aida0710.sedumnote.MainActivity
//   adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
// 使い方: ANDROID_HOME=... node scripts/app-checks/saveImageOnAndroid.mjs <画像を置くフォルダ> <貼る写真のファイル>

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { captureScreen as captureDeviceScreen, pause, readWebViewOrigin, screenElements, shell, tapOnDevice } from "./androidDevice.mjs";
import { PASSPHRASE } from "./checkDevices.mjs";

const [outputDirectory, photoPath] = process.argv.slice(2);
const captureScreen = (name) => captureDeviceScreen(outputDirectory, name);
const SAVED_FILE_NAME = "saved-from-note.png";
// OS の保存の画面が開く・閉じてファイルが書かれるまでの待ち。
const SAVE_SCREEN_WAIT_MILLISECONDS = 4_000;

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

const photo = readFileSync(photoPath);
await app.locator('input[type="file"][accept="image/*"]:not([capture])').first().setInputFiles({ name: SAVED_FILE_NAME, mimeType: "image/png", buffer: photo });
const image = app.locator(".attachment-image img");
await image.waitFor();
const saveButton = app.getByRole("button", { name: `${SAVED_FILE_NAME}を保存` });
console.log("写真を選ぶ前のボタンの opacity:", await saveButton.evaluate((button) => getComputedStyle(button).opacity));
await tapOnDevice({ locator: image, webViewOrigin });
await pause(500);
console.log("写真を選んだあとのボタンの opacity:", await saveButton.evaluate((button) => getComputedStyle(button).opacity));
captureScreen("android-image-selected");

await tapOnDevice({ locator: saveButton, webViewOrigin });
await pause(SAVE_SCREEN_WAIT_MILLISECONDS);
captureScreen("android-save-screen");
// OS の保存の画面の「保存」（SAVE）のボタンの位置を、画面の部品の一覧から読んで押す。
const bounds = /text="(?:SAVE|Save|保存)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(screenElements());
if (bounds === null) {
  throw new Error("保存の画面に「保存」のボタンが見つからない");
}
const [left, top, right, bottom] = bounds.slice(1).map(Number);
shell("input", "tap", String((left + right) / 2), String((top + bottom) / 2));
await pause(SAVE_SCREEN_WAIT_MILLISECONDS);
captureScreen("android-after-save");

const savedPath = shell("find", "/sdcard/", "-name", SAVED_FILE_NAME).trim().split("\n")[0];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
console.log("保存されたファイル:", savedPath || "(無い)");
console.log("貼った写真の sha256:", sha256(photo));
console.log("保存したファイルの sha256:", savedPath ? shell("sha256sum", savedPath).split(" ")[0] : "(無い)");
await browser.close();
