// パスフレーズの代わりに、OS が守るこのデバイスのキー（Android の生体認証で使うキー）で、手元の vault のマスターキーを開く。
//
// マスターキーを、パスフレーズで包んだもの（vaultDocument.ts）とは別に、デバイスのキーでも包んで手元に置く。
// 同期先とバックアップには入れない。マスターキーは変わらないので、パスフレーズを変えても包み直さなくてよい。

import type { LocalStore } from "../local/localStore";
import { importMasterKey, MASTER_KEY_LENGTH, withRawMasterKey } from "./vaultDocument";
import { readLocalVaultDocument, type VaultKey } from "./vaultSession";

// 包む・開くを OS に任せるキー。開くときに、OS が本人かを確かめる。
export type DeviceKey = {
  wrap: (plaintext: Uint8Array) => Promise<Uint8Array>;
  unwrap: (wrapped: Uint8Array) => Promise<Uint8Array>;
};

const WRAPPED_MASTER_KEY_NAME = "deviceKeyWrappedMasterKey";
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// パスフレーズでマスターキーを開き、デバイスのキーで包んで手元に置く。パスフレーズが違えば WrongPassphraseError。
// どの vault のキーかを見分けられるように、[マスターキー][vault の ID] を包む（別のスペースのものと入れ替わっても、開くときに分かる）。
export async function wrapMasterKeyWithDeviceKey(localStore: LocalStore, input: { passphrase: string; deviceKey: DeviceKey }): Promise<void> {
  const document = await readLocalVaultDocument(localStore);
  const wrapped = await withRawMasterKey(document, input.passphrase, async (rawMasterKey) => {
    const vaultId = textEncoder.encode(document.vaultId);
    const plaintext = new Uint8Array(MASTER_KEY_LENGTH + vaultId.length);
    plaintext.set(rawMasterKey);
    plaintext.set(vaultId, MASTER_KEY_LENGTH);
    try {
      return await input.deviceKey.wrap(plaintext);
    } finally {
      plaintext.fill(0);
    }
  });
  await localStore.writeSetting(WRAPPED_MASTER_KEY_NAME, wrapped);
}

export async function hasMasterKeyWrappedWithDeviceKey(localStore: LocalStore): Promise<boolean> {
  return (await localStore.readSetting<Uint8Array>(WRAPPED_MASTER_KEY_NAME)) !== undefined;
}

// デバイスのキーで包んだマスターキーを開く。包んだものが無ければ null。返したキーが手元の vault のものかは、
// 開くとき（vaultSession.ts の reopenLocalVaultWithKeyOf）に確かめる。
export async function openMasterKeyWithDeviceKey(localStore: LocalStore, deviceKey: DeviceKey): Promise<VaultKey | null> {
  const wrapped = await localStore.readSetting<Uint8Array>(WRAPPED_MASTER_KEY_NAME);
  if (wrapped === undefined) {
    return null;
  }
  const plaintext = await deviceKey.unwrap(wrapped);
  try {
    return {
      vaultId: textDecoder.decode(plaintext.subarray(MASTER_KEY_LENGTH)),
      masterKey: await importMasterKey(plaintext.subarray(0, MASTER_KEY_LENGTH)),
    };
  } finally {
    plaintext.fill(0);
  }
}

export async function forgetMasterKeyWrappedWithDeviceKey(localStore: LocalStore): Promise<void> {
  await localStore.writeSetting(WRAPPED_MASTER_KEY_NAME, undefined);
}
