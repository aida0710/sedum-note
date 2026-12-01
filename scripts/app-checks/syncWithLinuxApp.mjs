// Linux 版のアプリ（deb を入れたコンテナの中）と手元のブラウザで、両方向の同期を確かめる。
// アプリは tauri-driver（WebKitWebDriver）で操作する。手で流す確認の道具。
//
// 前提: integration/s3-up.sh、`npx vite --host 127.0.0.1 --port 5173`、scripts/app-checks/linux/ の
// コンテナで tauri-driver を 127.0.0.1:14444 に開いておく（README は linux/run-driver.sh）。
//
// 使い方: node scripts/app-checks/syncWithLinuxApp.mjs <画像を置くフォルダ>

import { writeFileSync } from "node:fs";
import { expectNoteFromApp, newCheckRemoteConfig, PASSPHRASE, REMOTE_FIELDS, startBrowserDevice, SYNC_KEY } from "./checkDevices.mjs";
import { WebDriverSession } from "./webDriverSession.mjs";

const outputDirectory = process.argv[2];
// 読み込み直した画面が出るまでの待ち。読み込み直す前の画面の欄を、新しい画面の欄と取り違えないように。
const RELOAD_WAIT_MILLISECONDS = 3_000;
const remote = await newCheckRemoteConfig();
const laptop = await startBrowserDevice(remote);

const app = await WebDriverSession.start("http://127.0.0.1:14444", {
  browserName: "wry",
  "tauri:options": { application: process.env.APP_PATH ?? "/usr/bin/sedum-note" },
});
try {
  await app.waitForXPath("//input[@type='password']", 30_000);
  await app.reloadInJapanese();
  await new Promise((resolve) => setTimeout(resolve, RELOAD_WAIT_MILLISECONDS));
  await app.type(await app.waitForXPath("//input[@id='setup-passphrase']", 30_000), PASSPHRASE);
  await app.type(await app.find("#setup-passphrase-confirm"), PASSPHRASE);
  await app.click(await app.findByXPath("//label[contains(., 'ほかのデバイスと同期する')]/input"));
  for (const [, inputId, field] of REMOTE_FIELDS) {
    const input = await app.waitForXPath(`//input[@id='${inputId}']`, 10_000);
    await app.command("POST", `/element/${input}/clear`, {});
    await app.type(input, remote[field]);
  }
  await app.click(await app.findByXPath("//button[normalize-space()='接続を確認']"));
  await app.type(await app.waitForXPath("//input[@id='sync-key']", 30_000), SYNC_KEY);
  await app.click(await app.findByXPath("//button[normalize-space()='参加']"));
  await app.waitForXPath("//button[contains(., 'PCで書いたメモ')]", 30_000);
  writeFileSync(`${outputDirectory}/linux-app-list.png`, await app.screenshotPng());

  await app.click(await app.findByXPath("//button[normalize-space()='メモを作成']"));
  await app.type(await app.waitForXPath("//textarea[@placeholder='タイトル']", 10_000), "アプリで書いたメモ");
  await app.type(await app.find(".ProseMirror"), "Linuxのアプリから同期");
  await new Promise((resolve) => setTimeout(resolve, 4_000));
  writeFileSync(`${outputDirectory}/linux-app-editor.png`, await app.screenshotPng());

  await expectNoteFromApp(laptop.page, `${outputDirectory}/browser-after-linux-app.png`);
  console.log("both directions synced");
} finally {
  await app.end().catch(() => undefined);
  await laptop.browser.close();
}
