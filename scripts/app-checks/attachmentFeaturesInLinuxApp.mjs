// Linux 版のアプリ（deb を入れたコンテナの中）で、添付まわりの機能のうち、WebView で動きの違う所を確かめる:
// 文字のファイルのプレビュー、動画の再生（再生できない形式では案内が出る）、写真のコピー、写真の配置と拡大。
// 手で流す確認の道具。
//
// 前提: scripts/app-checks/linux/run-driver.sh でコンテナを起動し、添付するファイルを
// /tmp/list.csv、/tmp/clip.mp4、/tmp/clip.webm、/tmp/photo-source.png に置いておく。
//
// 使い方: node scripts/app-checks/attachmentFeaturesInLinuxApp.mjs <画像を置くフォルダ>

import { writeFileSync } from "node:fs";
import { PASSPHRASE } from "./checkDevices.mjs";
import { WebDriverSession } from "./webDriverSession.mjs";

const outputDirectory = process.argv[2];
// 読み込み直した画面が出るまでの待ち。読み込み直す前の画面の欄を、新しい画面の欄と取り違えないように。
const RELOAD_WAIT_MILLISECONDS = 3_000;
// 動画を読み込んで再生が始まる（か、再生できないと分かる）までと、メニューや知らせが出るまでの待ち。
const SETTLE_MILLISECONDS = 3_000;
const pause = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MILLISECONDS));

const app = await WebDriverSession.start("http://127.0.0.1:14444", {
  browserName: "wry",
  "tauri:options": { application: "/usr/bin/sedum-note" },
});
const runInPage = (script, args = []) => app.command("POST", "/execute/sync", { script, args });

// 隠してあるファイルの入力欄は WebDriver から打てないので、見える状態にしてからパスを渡す。
async function attach(inputSelector, path) {
  await runInPage("document.querySelector(arguments[0]).hidden = false", [inputSelector]);
  await app.type(await app.find(inputSelector), path);
}

const clickButtonNamed = async (name) => app.click(await app.waitForXPath(`//button[@aria-label='${name}']`, 15_000));

try {
  await app.waitForXPath("//input[@type='password']", 30_000);
  await app.reloadInJapanese();
  await new Promise((resolve) => setTimeout(resolve, RELOAD_WAIT_MILLISECONDS));
  await app.type(await app.waitForXPath("//input[@id='setup-passphrase']", 30_000), PASSPHRASE);
  await app.type(await app.find("#setup-passphrase-confirm"), PASSPHRASE);
  await app.click(await app.findByXPath("//button[normalize-space()='作成']"));
  await app.click(await app.waitForXPath("//button[normalize-space()='メモを作成']", 30_000));
  await app.type(await app.waitForXPath("//textarea[@placeholder='タイトル']", 10_000), "添付の確認");

  const fileInput = "input[type=file]:not([accept])";
  await attach(fileInput, "/tmp/list.csv");
  await clickButtonNamed("list.csvをプレビュー");
  await app.waitForXPath("//*[contains(@class,'attachment-text-preview')]//pre", 15_000);
  console.log("文字のプレビュー:", JSON.stringify(await runInPage("return document.querySelector('.attachment-text-preview pre').textContent")));

  for (const clip of ["clip.webm", "clip.mp4"]) {
    await attach(fileInput, `/tmp/${clip}`);
    await clickButtonNamed(`${clip}を再生`);
    await pause();
    console.log(`${clip}:`, JSON.stringify(await runInPage(`
      const node = [...document.querySelectorAll(".attachment-file")].find((file) => file.textContent.includes(arguments[0]));
      const video = node.querySelector("video");
      return { videoWidth: video?.videoWidth ?? null, currentTime: video?.currentTime ?? null, message: node.querySelector(".attachment-video.hint")?.textContent ?? null };`, [clip])));
  }
  writeFileSync(`${outputDirectory}/linux-attachment-previews.png`, await app.screenshotPng());

  await attach("input[type=file][accept='image/*']:not([capture])", "/tmp/photo-source.png");
  await app.waitForXPath("//*[contains(@class,'attachment-image')]//img", 15_000);
  // 右クリックのメニューを開く（WebDriver には右クリックが無いので、画面の側から contextmenu を送る）。
  const openImageMenu = () => runInPage(`
    const image = document.querySelector(".attachment-image");
    const box = image.getBoundingClientRect();
    image.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 40, clientY: box.top + 40 }));`);
  await openImageMenu();
  console.log("メニューの項目:", JSON.stringify(await runInPage("return [...document.querySelectorAll('[role=menu] button')].map((item) => item.textContent)")));
  // コピーは、利用者の操作から始めないと断られるので、項目を WebDriver のクリックで押す。
  await app.click(await app.waitForXPath("//*[@role='menu']//button[normalize-space()='コピー']", 10_000));
  await pause();
  console.log("コピーのあとの知らせ:", JSON.stringify(await runInPage("return [...document.querySelectorAll('[role=status]')].map((status) => status.textContent)")));

  await openImageMenu();
  await app.click(await app.waitForXPath("//*[@role='menu']//button[normalize-space()='右寄せ']", 10_000));
  await openImageMenu();
  await app.click(await app.waitForXPath("//*[@role='menu']//button[normalize-space()='拡大']", 10_000));
  await pause();
  console.log("拡大のダイアログ:", JSON.stringify(await runInPage("return document.querySelector('[role=dialog]')?.getAttribute('aria-label') ?? null")));
  writeFileSync(`${outputDirectory}/linux-image-viewer.png`, await app.screenshotPng());
} finally {
  await app.end().catch(() => undefined);
}
