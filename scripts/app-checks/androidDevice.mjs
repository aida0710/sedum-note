// Android のエミュレーターに入れたアプリを、adb と WebView の DevTools から操作するための道具。
// shareToAndroidApp.mjs と launchRequestsOnAndroid.mjs が使う。
//
// 前提: ANDROID_HOME。エミュレーターは ANDROID_SERIAL（既定は emulator-5580）。

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { connectToAppPage } from "./devToolsPage.mjs";

export const APP_PACKAGE = "com.github.aida0710.sedumnote";
const adb = `${process.env.ANDROID_HOME}/platform-tools/adb`;
const device = process.env.ANDROID_SERIAL ?? "emulator-5580";
const DEVTOOLS_PORT = 9333;

export const shell = (...args) => execFileSync(adb, ["-s", device, "shell", ...args], { encoding: "utf8" });
// エミュレーター自身への命令（指紋のセンサーに触れる、など）。
export const emulatorConsole = (...args) => execFileSync(adb, ["-s", device, "emu", ...args], { encoding: "utf8" });

// エミュレーターの画面を adb で撮る（WebView の外のバーやキーボードも写る）。
export function captureScreen(outputDirectory, name) {
  writeFileSync(`${outputDirectory}/${name}.png`, execFileSync(adb, ["-s", device, "exec-out", "screencap", "-p"]));
}

// 画面の部品の一覧（uiautomator）を置く、端末の中のファイル。
const SCREEN_ELEMENTS_FILE = "/sdcard/sedum-note-screen-elements.xml";

// いまの画面の部品の一覧（XML）。WebView の外の、OS の画面のボタンの位置を探すのに使う。
export function screenElements() {
  shell("uiautomator", "dump", SCREEN_ELEMENTS_FILE);
  return shell("cat", SCREEN_ELEMENTS_FILE);
}

export const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// 起動し直すと WebView の DevTools の口の名前（プロセスの番号つき）が変わるので、そのたびにつなぎ直す。
export function connectToApp() {
  const pid = shell("pidof", APP_PACKAGE).trim();
  execFileSync(adb, ["-s", device, "forward", `tcp:${DEVTOOLS_PORT}`, `localabstract:webview_devtools_remote_${pid}`]);
  return connectToAppPage(DEVTOOLS_PORT);
}

// WebView の画面の上での位置（端末の px）。ページの座標（CSS px）を端末の座標へ直すのに使う。
export async function readWebViewOrigin(devToolsPort = DEVTOOLS_PORT) {
  const targets = await (await fetch(`http://127.0.0.1:${devToolsPort}/json/list`)).json();
  return JSON.parse(targets.find((target) => target.type === "page" && target.url.startsWith("http")).description);
}

// 要素の中の位置（割合）を、端末の画面の座標にする。画面の外にある要素は、先に見える所まで送る。
// Playwright の tap は、WebView につないだページでは使えないので、この座標へ adb でタップを送る。
export async function devicePointOf({ locator, webViewOrigin, xFraction = 0.5, yFraction = 0.5 }) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  const pixelRatio = await locator.evaluate(() => window.devicePixelRatio);
  return {
    x: Math.round(webViewOrigin.screenX + (box.x + box.width * xFraction) * pixelRatio),
    y: Math.round(webViewOrigin.screenY + (box.y + box.height * yFraction) * pixelRatio),
    pixelRatio,
  };
}

export async function tapOnDevice({ locator, webViewOrigin }) {
  const { x, y } = await devicePointOf({ locator, webViewOrigin });
  shell("input", "tap", String(x), String(y));
}
