// Linux 版のアプリ（deb を入れたコンテナの中）で、ファイルと写真を添付し、それぞれ保存のダイアログから
// ファイルに書けるかを確かめる。手で流す確認の道具。
//
// 前提: scripts/app-checks/linux/run-driver.sh でコンテナを起動し、コンテナに xdotool を入れ、
// 添付するファイルを /tmp/estimate-source.txt に、添付する写真を /tmp/photo-source.png に置いておく。
// 保存のダイアログ（GTK）は WebDriver から触れないので、xdotool で Enter を送って既定の場所に保存する。
//
// 使い方: node scripts/app-checks/saveFileInLinuxApp.mjs <画像を置くフォルダ>

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { PASSPHRASE } from "./checkDevices.mjs";
import { WebDriverSession } from "./webDriverSession.mjs";

const outputDirectory = process.argv[2];
// 読み込み直した画面が出るまでの待ち。読み込み直す前の画面の欄を、新しい画面の欄と取り違えないように。
const RELOAD_WAIT_MILLISECONDS = 3_000;
// 保存のダイアログが開く・閉じてファイルが書かれるまでの待ち。
const DIALOG_WAIT_MILLISECONDS = 4_000;
const CONTAINER = "sedum-note-linux-drive";
const inContainer = (command) => execFileSync("docker", ["exec", "-e", "DISPLAY=:99", CONTAINER, "sh", "-c", command]).toString();

// /tmp に置いたファイルを添付し、保存のボタンから既定の場所（アプリの作業フォルダ）に保存して、元と同じ中身かを出す。
async function attachAndSave({ inputSelector, attachedNodeClass, saveButtonSelector, sourceFileName, screenshotName }) {
  // 隠してあるファイルの入力欄は WebDriver から打てないので、見える状態にしてからパスを渡す。
  await app.command("POST", "/execute/sync", { script: "document.querySelector(arguments[0]).hidden = false", args: [inputSelector] });
  await app.type(await app.find(inputSelector), `/tmp/${sourceFileName}`);
  await app.waitForXPath(`//*[contains(@class,'${attachedNodeClass}')]//button`, 15_000);
  writeFileSync(`${outputDirectory}/${screenshotName}`, await app.screenshotPng());

  // 保存のボタンを押すとダイアログが開き、閉じるまで click が返らないことがあるので、画面の側から押す。
  await app.command("POST", "/execute/sync", { script: "const selector = arguments[0]; setTimeout(() => document.querySelector(selector).click(), 0)", args: [saveButtonSelector] });
  await new Promise((resolve) => setTimeout(resolve, DIALOG_WAIT_MILLISECONDS));
  console.log("windows:", inContainer("xdotool search --onlyvisible --name . getwindowname %@ 2>/dev/null || true").trim());
  inContainer("xdotool key Return");
  await new Promise((resolve) => setTimeout(resolve, DIALOG_WAIT_MILLISECONDS));
  console.log(`saved ${sourceFileName}:`, inContainer(`for f in $(find / -xdev -name "${sourceFileName}" -not -path "/tmp/*" 2>/dev/null); do echo "$f"; cmp "$f" "/tmp/${sourceFileName}" && echo same; done`).trim());
}

const app = await WebDriverSession.start("http://127.0.0.1:14444", {
  browserName: "wry",
  "tauri:options": { application: "/usr/bin/sedum-note" },
});
try {
  await app.waitForXPath("//input[@type='password']", 30_000);
  await app.reloadInJapanese();
  await new Promise((resolve) => setTimeout(resolve, RELOAD_WAIT_MILLISECONDS));
  await app.type(await app.waitForXPath("//input[@id='setup-passphrase']", 30_000), PASSPHRASE);
  await app.type(await app.find("#setup-passphrase-confirm"), PASSPHRASE);
  await app.click(await app.findByXPath("//button[normalize-space()='作成']"));
  await app.click(await app.waitForXPath("//button[normalize-space()='メモを作成']", 30_000));
  await app.type(await app.waitForXPath("//textarea[@placeholder='タイトル']", 10_000), "資料つき");

  await attachAndSave({
    inputSelector: "input[type=file]:not([accept])",
    attachedNodeClass: "attachment-file",
    saveButtonSelector: ".attachment-file button",
    sourceFileName: "estimate-source.txt",
    screenshotName: "linux-file-node.png",
  });
  await attachAndSave({
    inputSelector: "input[type=file][accept='image/*']:not([capture])",
    attachedNodeClass: "attachment-image",
    saveButtonSelector: ".attachment-image .image-action-button:last-child",
    sourceFileName: "photo-source.png",
    screenshotName: "linux-image-node.png",
  });
} finally {
  await app.end().catch(() => undefined);
}
