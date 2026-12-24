// 指紋などの生体認証でのロック解除（Android のアプリだけ）。ネイティブ側の窓口（BiometricKeyBridge.kt）を、試験のページの中の
// 代わりのもので置き換えて、画面の動きを確かめる。本物の Keystore と指紋では、scripts/app-checks/biometricUnlockOnAndroid.mjs で確かめる。

import { expect, type Page, test } from "@playwright/test";
import { createNoteOnDesktop, openSettingsPage, PASSPHRASE, startLocalVault, unlockApp } from "./devices";

type BiometricOutcome = "accept" | "canceled" | "lockedOut";
type StandInKey = { authentication: string; key: string; outcome: BiometricOutcome; promptCount: number };
type WindowWithStandInKey = Window & { standInKey: StandInKey };

// ページを読み込み直しても、キーの状態が残るようにする（本物のキーは OS が持つ）。
const STAND_IN_KEY_STORAGE = "e2e:standInBiometricKey";

async function installStandInBridge(page: Page, authentication = "ready"): Promise<void> {
  await page.addInitScript(({ storageKey, initialAuthentication }) => {
    const initial: StandInKey = { authentication: initialAuthentication, key: "absent", outcome: "accept", promptCount: 0 };
    const standInKey = new Proxy<StandInKey>({ ...initial, ...JSON.parse(localStorage.getItem(storageKey) ?? "{}") }, {
      set(target, property, value) {
        Reflect.set(target, property, value);
        localStorage.setItem(storageKey, JSON.stringify(target));
        return true;
      },
    });
    const bridge = new EventTarget() as EventTarget & { postMessage: (message: string) => void };
    const answer = (request: { command: string; bytes?: string }): object => {
      switch (request.command) {
        case "readStatus":
          return { result: { authentication: standInKey.authentication, key: standInKey.key } };
        case "createKey":
          standInKey.key = "usable";
          return { result: {} };
        case "deleteKey":
          standInKey.key = "absent";
          return { result: {} };
        case "wrap":
          return { result: { bytes: request.bytes } };
        default:
          standInKey.promptCount += 1;
          return standInKey.outcome === "accept" ? { result: { bytes: request.bytes } } : { failure: standInKey.outcome, detail: "" };
      }
    };
    bridge.postMessage = (message) => {
      const request = JSON.parse(message);
      setTimeout(() => bridge.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ ...answer(request), requestId: request.requestId }) })));
    };
    Object.assign(window, { SedumNoteBiometricKey: bridge, standInKey });
  }, { storageKey: STAND_IN_KEY_STORAGE, initialAuthentication: authentication });
}

const changeStandInKey = (page: Page, changes: Partial<StandInKey>) =>
  page.evaluate((values) => void Object.assign((window as unknown as WindowWithStandInKey).standInKey, values), changes);
const promptCountOf = (page: Page) => page.evaluate(() => (window as unknown as WindowWithStandInKey).standInKey.promptCount);

const biometricSwitch = (page: Page) => page.getByRole("switch", { name: "生体認証でロックを解除" });
const biometricButton = (page: Page) => page.getByRole("button", { name: "生体認証で解除" });
const unlockHeading = (page: Page) => page.getByRole("heading", { name: "ロックを解除", exact: true });

async function turnOnBiometricUnlock(page: Page, passphrase = PASSPHRASE): Promise<void> {
  await openSettingsPage(page, "セキュリティ");
  await biometricSwitch(page).click();
  await page.getByRole("dialog").getByLabel("パスフレーズ", { exact: true }).fill(passphrase);
  await page.getByRole("dialog").getByRole("button", { name: "オンにする" }).click();
}

async function startWithBiometricUnlock(page: Page): Promise<void> {
  await installStandInBridge(page);
  await startLocalVault(page);
  await createNoteOnDesktop(page, "買い物");
  await turnOnBiometricUnlock(page);
  await expect(biometricSwitch(page)).toBeChecked();
}

test("初めはオフ。オンにすると、開き直したときにパスフレーズを入れずに開く", async ({ page }) => {
  await installStandInBridge(page);
  await startLocalVault(page);
  await createNoteOnDesktop(page, "買い物");
  await page.reload();
  await expect(unlockHeading(page)).toBeVisible();
  await expect(biometricButton(page)).toHaveCount(0);
  await unlockApp(page);

  await turnOnBiometricUnlock(page);
  await expect(biometricSwitch(page)).toBeChecked();
  await page.reload();
  await expect(page.getByRole("button", { name: /買い物/ }).first()).toBeVisible();
});

test("自分でロックした直後は生体認証の画面を出さず、ボタンを押すと開く", async ({ page }) => {
  await startWithBiometricUnlock(page);
  const promptCount = await promptCountOf(page);
  await page.getByRole("button", { name: "今すぐロック" }).click();
  await expect(biometricButton(page)).toBeVisible();
  expect(await promptCountOf(page)).toBe(promptCount);
  await biometricButton(page).click();
  await expect(page.getByRole("button", { name: /買い物/ }).first()).toBeVisible();
});

test("操作が無くて自動でロックしたあとは、ボタンを押さなくても生体認証で開く", async ({ page }) => {
  await page.clock.install();
  await startWithBiometricUnlock(page);
  await page.getByLabel("操作が無いときに自動でロック").selectOption({ label: "15分" });
  const promptCount = await promptCountOf(page);
  await page.clock.fastForward("16:00");
  await expect.poll(() => promptCountOf(page)).toBe(promptCount + 1);
  await expect(page.getByRole("button", { name: /買い物/ }).first()).toBeVisible();
});

test("生体認証をやめると誤りを出さず、パスフレーズで開ける", async ({ page }) => {
  await startWithBiometricUnlock(page);
  await changeStandInKey(page, { outcome: "canceled" });
  await page.reload();
  await expect(biometricButton(page)).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await unlockApp(page);
  await expect(page.getByRole("button", { name: /買い物/ }).first()).toBeVisible();
});

test("失敗が続いて止められたら、理由を出す。パスフレーズを打ち始めると消える", async ({ page }) => {
  await startWithBiometricUnlock(page);
  await changeStandInKey(page, { outcome: "lockedOut" });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("一時的に使えません");
  await page.getByLabel("パスフレーズ", { exact: true }).fill("c");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("端末の指紋が変わったら理由を出し、パスフレーズで解除したあとはオフに戻る", async ({ page }) => {
  await startWithBiometricUnlock(page);
  await changeStandInKey(page, { key: "invalidated" });
  await page.reload();
  await expect(page.getByRole("status")).toContainText("指紋などが変更されたため");
  await expect(biometricButton(page)).toHaveCount(0);
  await unlockApp(page);
  await openSettingsPage(page, "セキュリティ");
  await expect(biometricSwitch(page)).not.toBeChecked();
  await page.reload();
  await expect(unlockHeading(page)).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("オンにするときにパスフレーズを間違えるか、生体認証をやめると、オフのまま", async ({ page }) => {
  await installStandInBridge(page);
  await startLocalVault(page);
  await createNoteOnDesktop(page, "買い物");
  await turnOnBiometricUnlock(page, "a wrong passphrase");
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("パスフレーズが正しくありません。");
  await changeStandInKey(page, { outcome: "canceled" });
  await page.getByRole("dialog").getByLabel("パスフレーズ", { exact: true }).fill(PASSPHRASE);
  await page.getByRole("dialog").getByRole("button", { name: "オンにする" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("生体認証を中止しました。");
  await page.getByRole("dialog").getByRole("button", { name: "キャンセル" }).click();
  await expect(biometricSwitch(page)).not.toBeChecked();
});

test("オンにするダイアログは、開くとすぐパスフレーズを打て、Esc で閉じるとスイッチに戻る", async ({ page }) => {
  await installStandInBridge(page);
  await startLocalVault(page);
  await openSettingsPage(page, "セキュリティ");
  await biometricSwitch(page).focus();
  await page.keyboard.press("Space");
  const passphraseField = page.getByRole("dialog").getByLabel("パスフレーズ", { exact: true });
  await expect(passphraseField).toBeFocused();
  await page.keyboard.type("abc");
  await expect(passphraseField).toHaveValue("abc");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "生体認証でロックを解除" })).toHaveCount(0);
  await expect(biometricSwitch(page)).toBeFocused();
  await expect(biometricSwitch(page)).not.toBeChecked();
});

test("オフにすると、開き直したときにパスフレーズを聞く", async ({ page }) => {
  await startWithBiometricUnlock(page);
  await biometricSwitch(page).click();
  await expect(biometricSwitch(page)).not.toBeChecked();
  await page.reload();
  await expect(unlockHeading(page)).toBeVisible();
  await expect(biometricButton(page)).toHaveCount(0);
});

test("オンにしたあとで作ったスペースも、生体認証で開く", async ({ page }) => {
  await startWithBiometricUnlock(page);
  await openSettingsPage(page, "一般");
  await page.getByRole("button", { name: "スペースを追加" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("仕事");
  await page.getByRole("dialog").getByRole("button", { name: "追加" }).click();
  await page.getByLabel("パスフレーズ", { exact: true }).fill(PASSPHRASE);
  await page.getByRole("button", { name: "作成" }).click();
  await createNoteOnDesktop(page, "議事録");
  await openSettingsPage(page, "セキュリティ");
  await expect(biometricSwitch(page)).toBeChecked();
  await page.reload();
  await expect(page.getByRole("button", { name: /議事録/ }).first()).toBeVisible();
});

test("指紋などを端末に登録していなければ、オンにできない", async ({ page }) => {
  await installStandInBridge(page, "notEnrolled");
  await startLocalVault(page);
  await openSettingsPage(page, "セキュリティ");
  await expect(biometricSwitch(page)).toBeDisabled();
  await expect(page.getByText("Androidの設定で画面ロックと指紋などを登録してください")).toBeVisible();
});

test("Web版とPCのアプリには、生体認証の設定を出さない", async ({ page }) => {
  await startLocalVault(page);
  await openSettingsPage(page, "セキュリティ");
  await expect(page.getByRole("button", { name: "今すぐロック" })).toBeVisible();
  await expect(biometricSwitch(page)).toHaveCount(0);
});
