// Android のエミュレーターに入れたアプリで、指紋でのロック解除を、本物の Keystore と OS の指紋の画面で確かめる。
// 手で流す確認の道具で、CI では流さない。配布用（最適化あり）の APK で流す。
//
// 前提: 確認専用のエミュレーターに、アプリを入れておく。始めに、アプリのデータと、画面ロックの PIN・指紋を作り直す。
// OS の指紋の画面は、画面の撮影では真っ黒になるので、画像に残さない。
// 使い方: ANDROID_HOME=... node scripts/app-checks/biometricUnlockOnAndroid.mjs <画像を置くフォルダ>
//
// 確かめること:
//   1. 設定でオンにすると、アプリを止めて開き直したときに、指紋だけで開く。登録の無い指では開かない
//   2. OS の画面の「パスフレーズを使う」を押すと、誤りを出さずにアプリの画面へ戻る。自分でロックした直後は、OS の画面を自動で出さない
//   3. あとから足したスペースも、指紋で開く
//   4. 登録の無い指が続くと OS が指紋を止め、理由が出て、パスフレーズで開ける
//   5. 端末に指紋を足すと、指紋では開けなくなり、パスフレーズで開くと設定がオフに戻る
//   6. このデバイスのデータを削除すると、Keystore のキーも消える

import { APP_PACKAGE, captureScreen as captureDeviceScreen, connectToApp, emulatorConsole, pause, screenElements, shell } from "./androidDevice.mjs";
import { translate, translateToEnglish } from "./appMessages.mjs";
import { PASSPHRASE } from "./checkDevices.mjs";

const outputDirectory = process.argv[2];
// WebView が、直前の操作の結果を描き終えるまで。
const PAINT_MILLISECONDS = 600;
async function captureScreen(name) {
  await pause(PAINT_MILLISECONDS);
  captureDeviceScreen(outputDirectory, name);
}
const DEVICE_PIN = "1111";
const REGISTERED_FINGER = 1;
const UNREGISTERED_FINGER = 7;
const FINGER_ADDED_LATER = 2;
// 指を置いてから離すまで。
const FINGER_TOUCH_MILLISECONDS = 300;
// 自分でロックした直後に、認証の画面が出てしまわないかを見る時間。
const TIME_FOR_UNWANTED_PROMPT_MILLISECONDS = 2_000;
// OS は、続けて 5 回失敗すると指紋を 30 秒止める。
const FAILURES_UNTIL_LOCKOUT = 5;
// 指紋の登録の画面で、読み取りか、次へ進むボタンを押す回数の上限。
const MAX_ENROLLMENT_STEPS = 20;
// 設定アプリの登録の画面は、まれに白いまま進まない。そのときは開き直す。
const MAX_ENROLLMENT_ATTEMPTS = 3;
const ENROLLMENT_BUTTONS = /^(More|I agree|Agree|Next|Start|Done)$/i;

async function touchFinger(finger) {
  emulatorConsole("finger", "touch", String(finger));
  await pause(FINGER_TOUCH_MILLISECONDS);
  emulatorConsole("finger", "remove", String(finger));
}

const isPromptShown = () => /mCurrentFocus=.*BiometricPrompt/.test(shell("dumpsys", "window"));

async function waitForPrompt() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (isPromptShown()) {
      // 画面が出てから、センサーが読み取りを始めるまで。
      await pause(700);
      return;
    }
    await pause(250);
  }
  throw new Error("the biometric prompt did not appear");
}

async function restartApp() {
  shell("am", "force-stop", APP_PACKAGE);
  shell("am", "start", "-W", "-n", `${APP_PACKAGE}/.MainActivity`);
  await pause(1_500);
  return connectToApp();
}

const ok = (description) => console.log(`ok: ${description}`);
const isLocked = (app) => app.evaluate(`document.body.innerText.includes(${JSON.stringify(translate("unlock.title"))}) && Boolean(document.getElementById("unlock-passphrase"))`);
const BIOMETRIC_SWITCH = `document.getElementById("biometric-unlock")`;

async function unlockWithPassphrase(app) {
  await app.fillByLabel(translate("setup.passphrase"), PASSPHRASE);
  await app.clickButton(translate("unlock.submit"));
  await app.waitFor("the workspace", `Boolean(document.querySelector(".phone .fab"))`);
}

async function openSecuritySettings(app) {
  await app.clickButton("設定");
  await app.clickButton("セキュリティ");
  await app.waitFor("the biometric unlock switch", `Boolean(${BIOMETRIC_SWITCH})`);
}

async function openEnrollment() {
  // 設定アプリに前の画面が残っていると、登録の画面が開かない。
  shell("am", "force-stop", "com.android.settings");
  shell("am", "start", "-a", "android.settings.FINGERPRINT_ENROLL");
  await pause(3_000);
  shell("input", "text", DEVICE_PIN);
  shell("input", "keyevent", "KEYCODE_ENTER");
  await pause(2_500);
}

// OS の画面の部品を、文言で探す。無ければ undefined。
function findScreenElement(matchesText) {
  const found = [...screenElements().matchAll(/text="([^"]+)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].find(([, text]) => matchesText(text));
  if (found === undefined) return undefined;
  const [left, top, right, bottom] = found.slice(2).map(Number);
  return { centerX: (left + right) / 2, centerY: (top + bottom) / 2 };
}

const tapScreenElement = ({ centerX, centerY }) => shell("input", "tap", String(centerX), String(centerY));

const findEnrollmentButton = () => findScreenElement((text) => ENROLLMENT_BUTTONS.test(text));

async function enrollFinger(finger) {
  const countAfterEnrolling = enrolledFingerCount() + 1;
  for (let attempt = 0; attempt < MAX_ENROLLMENT_ATTEMPTS; attempt += 1) {
    await openEnrollment();
    // 始めの説明の画面には、必ず進むボタンがある。
    if (findEnrollmentButton() === undefined) continue;
    for (let step = 0; step < MAX_ENROLLMENT_STEPS && enrolledFingerCount() < countAfterEnrolling; step += 1) {
      const button = findEnrollmentButton();
      if (button) {
        tapScreenElement(button);
      } else {
        await touchFinger(finger);
      }
      await pause(700);
    }
    if (enrolledFingerCount() === countAfterEnrolling) {
      shell("input", "keyevent", "KEYCODE_HOME");
      return;
    }
  }
  throw new Error(`could not enroll the finger ${finger}`);
}

// 前に流したときの指紋が残っていると、同じ指をもう登録できない。PIN を外すと、OS が登録した指紋も消す。
async function resetFingers() {
  shell(`locksettings clear --old ${DEVICE_PIN} || true`);
  await pause(1_500);
  if (enrolledFingerCount() > 0) {
    throw new Error("fingers are still enrolled after removing the PIN");
  }
  shell("locksettings", "set-pin", DEVICE_PIN);
  await enrollFinger(REGISTERED_FINGER);
}

const enrolledFingerCount = () => Number(/"count":(\d+)/.exec(shell("dumpsys", "fingerprint"))?.[1] ?? 0);

await resetFingers();
shell("pm", "clear", APP_PACKAGE);

// エミュレーターの言語は英語なので、道具が使う日本語の文言にそろえる。
let app = await restartApp();
await app.evaluate(`localStorage.setItem("sedum-note:devicePreferences", JSON.stringify({ language: "ja", checkForUpdates: false }))`);
await app.reload();
await pause(1_500);
await app.fillByLabel("パスフレーズ", PASSPHRASE);
await app.fillByLabel("パスフレーズ（確認）", PASSPHRASE);
await app.clickButton("作成");
await app.waitFor("the workspace", `Boolean(document.querySelector(".phone .fab"))`);

// 1. オンにして、指紋だけで開く。
await openSecuritySettings(app);
await captureScreen("settings-off");
await app.evaluate(`${BIOMETRIC_SWITCH}.click()`);
await app.fillBySelector(".dialog input[type=password]", PASSPHRASE);
await captureScreen("turn-on-dialog");
await app.clickButton(translate("biometricUnlock.turnOn"));
await waitForPrompt();
await touchFinger(REGISTERED_FINGER);
await app.waitFor("the switch turned on", `${BIOMETRIC_SWITCH}.checked`);
await captureScreen("settings-on");
app.close();
app = await restartApp();
await waitForPrompt();
await touchFinger(UNREGISTERED_FINGER);
await pause(1_500);
if (!(await isLocked(app))) {
  throw new Error("an unregistered finger opened the app");
}
await touchFinger(REGISTERED_FINGER);
await app.waitFor("the workspace", `Boolean(document.querySelector(".phone .fab"))`);
ok("a registered finger opens the app after a restart, and an unregistered finger does not");

// 2. OS の画面から戻る。自分でロックした直後は、自動で出さない。
await openSecuritySettings(app);
await app.clickButton(translate("settings.lockNow"));
await app.waitForText(translate("unlock.title"));
await pause(TIME_FOR_UNWANTED_PROMPT_MILLISECONDS);
if (isPromptShown()) {
  throw new Error("the biometric prompt appeared right after the user locked the app");
}
await app.clickButton(translate("biometricUnlock.unlock"));
await waitForPrompt();
tapScreenElement(findScreenElement((text) => text === translate("biometricUnlock.usePassphrase")));
await pause(1_000);
if (isPromptShown() || !(await isLocked(app)) || (await app.evaluate(`Boolean(document.querySelector("[role=alert]"))`))) {
  throw new Error("the button on the biometric prompt did not return to the unlock screen without an error");
}
await app.clickButton(translate("biometricUnlock.unlock"));
await waitForPrompt();
await touchFinger(REGISTERED_FINGER);
await app.waitFor("the workspace", `Boolean(document.querySelector(".phone .fab"))`);
ok("the prompt does not appear by itself after the user locks the app, and its button returns to the passphrase");

// 3. あとから足したスペース。
await app.clickButton("設定");
await app.clickButton("一般");
await app.clickButton(translate("space.add"));
await app.fillBySelector(".dialog input", "仕事");
await app.evaluate(`[...document.querySelectorAll(".dialog button")].find((button) => button.textContent === ${JSON.stringify(translate("common.add"))}).click()`);
await app.waitForText("スペース「仕事」を始める");
await app.fillByLabel("パスフレーズ", PASSPHRASE);
await app.clickButton("作成");
await app.waitFor("the workspace", `Boolean(document.querySelector(".phone .fab"))`);
await openSecuritySettings(app);
await app.waitFor("the switch turned on in the new space", `${BIOMETRIC_SWITCH}.checked`);
app.close();
app = await restartApp();
await waitForPrompt();
await touchFinger(REGISTERED_FINGER);
await app.waitFor("the workspace", `Boolean(document.querySelector(".phone .fab"))`);
ok("a space added later also opens with a finger");

// 4. 失敗が続いて止められる。
app.close();
app = await restartApp();
await waitForPrompt();
for (let failure = 0; failure < FAILURES_UNTIL_LOCKOUT; failure += 1) {
  await touchFinger(UNREGISTERED_FINGER);
  await pause(900);
}
await app.waitForText(translate("error.biometricKey.lockedOut"));
await captureScreen("locked-out");
await unlockWithPassphrase(app);
ok("after repeated failures the reason is shown and the passphrase still opens the app");

// 5. 端末に指紋を足す。
app.close();
shell("am", "force-stop", APP_PACKAGE);
await enrollFinger(FINGER_ADDED_LATER);
app = await restartApp();
await app.waitForText(translate("biometricUnlock.stopped"));
if (isPromptShown()) {
  throw new Error("the biometric prompt appeared although the key is no longer usable");
}
await captureScreen("stopped-after-enrolling");
await unlockWithPassphrase(app);
await openSecuritySettings(app);
if (await app.evaluate(`${BIOMETRIC_SWITCH}.checked`)) {
  throw new Error("biometric unlock stayed on after another finger was enrolled");
}
ok("enrolling another finger stops biometric unlock until it is turned on again");

// 6. データの削除で、キーも消える。もう一度オンにしてから消す。
await app.evaluate(`${BIOMETRIC_SWITCH}.click()`);
await app.fillBySelector(".dialog input[type=password]", PASSPHRASE);
await app.clickButton(translate("biometricUnlock.turnOn"));
await waitForPrompt();
await touchFinger(FINGER_ADDED_LATER);
await app.waitFor("the switch turned on again", `${BIOMETRIC_SWITCH}.checked`);
await app.clickButton(translate("wipe.title"));
await app.clickButton(translate("wipe.confirmLabel"));
// 言語の設定も消えるので、エミュレーターの言語（英語）に戻る。
await app.waitForText(translateToEnglish("setup.passphraseConfirm"));
const keyState = await app.evaluate(`new Promise((resolve) => {
  SedumNoteBiometricKey.addEventListener("message", (event) => resolve(JSON.parse(event.data).result.key), { once: true });
  SedumNoteBiometricKey.postMessage(JSON.stringify({ command: "readStatus", requestId: "check" }));
})`);
if (keyState !== "absent") {
  throw new Error(`the key was left after erasing the data: ${keyState}`);
}
ok("erasing the data on this device also deletes the key");
app.close();
