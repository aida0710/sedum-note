// 指紋などの生体認証でのロック解除（Android のアプリだけ。初めはオフ）。オンにすると、このデバイスの全部のスペースのマスターキーを、
// 生体認証に通らないと使えないキー（platform/biometricKey.ts）で包んで、それぞれの手元の保存に置く。
// パスフレーズでの解除は、オンにしても残る。オンかどうかは、キーと包んだものがあるかで決まる（別の設定には持たない）。

import {
  forgetMasterKeyWrappedWithDeviceKey, hasMasterKeyWrappedWithDeviceKey, openMasterKeyWithDeviceKey, wrapMasterKeyWithDeviceKey,
} from "../../core/vault/deviceKeyUnlock";
import { type VaultKey, verifyPassphrase } from "../../core/vault/vaultSession";
import { biometricKey, createBiometricKey, deleteBiometricKey, hasBiometricKeyBridge, readBiometricKeyStatus } from "../platform/biometricKey";
import { createAppEnvironment } from "./appEnvironment";
import { readSpaceRegistry } from "./spaceRegistry";
import { environmentsWithVault } from "./spaceVaults";

// stopped は、端末に登録した指紋などが変わって、オンにしたときのキーが使えなくなった状態。
export type BiometricUnlockState = "off" | "on" | "stopped";

export async function readBiometricUnlockState(spaceId: string): Promise<BiometricUnlockState> {
  if (!hasBiometricKeyBridge() || !(await hasMasterKeyWrappedWithDeviceKey(createAppEnvironment(spaceId).localStore))) {
    return "off";
  }
  return (await readBiometricKeyStatus()).key === "usable" ? "on" : "stopped";
}

// パスフレーズが違えば WrongPassphraseError。最後に 1 度、生体認証で開けることを確かめ、やめたら・開けなければ元のオフに戻す。
export async function turnOnBiometricUnlock(input: { spaceId: string; passphrase: string }): Promise<void> {
  const openSpace = createAppEnvironment(input.spaceId);
  await verifyPassphrase(openSpace, input.passphrase);
  await createBiometricKey();
  try {
    for (const { localStore } of await environmentsWithVault(null)) {
      await wrapMasterKeyWithDeviceKey(localStore, { passphrase: input.passphrase, deviceKey: biometricKey });
    }
    await openMasterKeyWithDeviceKey(openSpace.localStore, biometricKey);
  } catch (error) {
    await turnOffBiometricUnlock();
    throw error;
  }
}

// 使えなくなったキーと、それで包んだものを片付ける。もう一度使うには、設定でオンにし直す（端末にあとから指紋などを登録した人が
// 開けるようになるので、自動ではオンに戻さない）。
export async function clearStoppedBiometricUnlock(spaceId: string): Promise<void> {
  if ((await readBiometricUnlockState(spaceId)) === "stopped") {
    await turnOffBiometricUnlock();
  }
}

export async function turnOffBiometricUnlock(): Promise<void> {
  for (const { localStore } of await environmentsWithVault(null)) {
    await forgetMasterKeyWrappedWithDeviceKey(localStore);
  }
  await deleteBiometricKey();
}

// 新しく作ったスペースも、ほかのスペースでオンにしてあれば、生体認証で開けるようにする。
export async function addSpaceToBiometricUnlock(input: { spaceId: string; passphrase: string }): Promise<void> {
  const otherStates = await Promise.all(readSpaceRegistry().spaces.filter(({ id }) => id !== input.spaceId).map(({ id }) => readBiometricUnlockState(id)));
  if (otherStates.includes("on")) {
    await wrapMasterKeyWithDeviceKey(createAppEnvironment(input.spaceId).localStore, { passphrase: input.passphrase, deviceKey: biometricKey });
  }
}

// OS の生体認証の画面を出し、通ったら、スペースのマスターキーを返す。やめた・通らなかったときは BiometricKeyError。
export function openMasterKeyWithBiometrics(spaceId: string): Promise<VaultKey | null> {
  return openMasterKeyWithDeviceKey(createAppEnvironment(spaceId).localStore, biometricKey);
}

// このデバイスのデータを消すときに、キーも消す（包んだものは、手元の保存と一緒に消える）。
export async function deleteBiometricUnlockKey(): Promise<void> {
  if (hasBiometricKeyBridge()) {
    await deleteBiometricKey();
  }
}
