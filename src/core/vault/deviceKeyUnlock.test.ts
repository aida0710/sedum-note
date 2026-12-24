import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import { exportBackup, restoreBackup } from "../backup/vaultBackup";
import { newRandomId } from "../crypto/randomId";
import { IndexedDbLocalStore } from "../local/indexedDbLocalStore";
import { MemoryObjectStore } from "../remote/memoryObjectStore";
import { type DeviceKey, forgetMasterKeyWrappedWithDeviceKey, hasMasterKeyWrappedWithDeviceKey, openMasterKeyWithDeviceKey, wrapMasterKeyWithDeviceKey } from "./deviceKeyUnlock";
import { WrongPassphraseError } from "./vaultDocument";
import { changePassphrase, reopenLocalVaultWithKeyOf, VaultKeyMismatchError, type VaultSessionEnvironment } from "./vaultSession";
import { createLocalVault, TEST_KDF_COST } from "./vaultTestDevices";

const PASSPHRASE = "correct horse battery";

function newEnvironment(): VaultSessionEnvironment {
  return { localStore: new IndexedDbLocalStore(`vault-${newRandomId()}`), createObjectStore: () => new MemoryObjectStore(), kdfCost: TEST_KDF_COST };
}

// Android の Keystore と同じ RSA-OAEP のキー（本人の確認はしない）。
async function newDeviceKey(): Promise<DeviceKey> {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, false, ["encrypt", "decrypt"],
  );
  return {
    wrap: async (plaintext) => new Uint8Array(await crypto.subtle.encrypt("RSA-OAEP", publicKey, new Uint8Array(plaintext))),
    unwrap: async (wrapped) => new Uint8Array(await crypto.subtle.decrypt("RSA-OAEP", privateKey, new Uint8Array(wrapped))),
  };
}

let deviceKey: DeviceKey;
beforeAll(async () => {
  deviceKey = await newDeviceKey();
});

async function newVaultWithWrappedKey() {
  const environment = newEnvironment();
  const unlocked = await createLocalVault(environment, PASSPHRASE);
  await unlocked.repository.createNote({ title: "買い物" });
  await wrapMasterKeyWithDeviceKey(environment.localStore, { passphrase: PASSPHRASE, deviceKey });
  return { environment, unlocked };
}

async function noteTitlesOpenedWithDeviceKey(environment: VaultSessionEnvironment): Promise<string[]> {
  const key = await openMasterKeyWithDeviceKey(environment.localStore, deviceKey);
  const reopened = await reopenLocalVaultWithKeyOf(environment, key!);
  return reopened.repository.notes().map((note) => note.content.title);
}

describe("デバイスのキーでマスターキーを開く", () => {
  it("パスフレーズを入れずに vault を開き、メモを読める", async () => {
    const { environment } = await newVaultWithWrappedKey();
    expect(await noteTitlesOpenedWithDeviceKey(environment)).toEqual(["買い物"]);
  });

  it("パスフレーズを変えたあとも、そのまま開ける", async () => {
    const { environment } = await newVaultWithWrappedKey();
    await changePassphrase(environment, { current: PASSPHRASE, next: "another long passphrase" });
    expect(await noteTitlesOpenedWithDeviceKey(environment)).toEqual(["買い物"]);
  });

  it("パスフレーズが違えば断り、何も置かない", async () => {
    const environment = newEnvironment();
    await createLocalVault(environment, PASSPHRASE);
    await expect(wrapMasterKeyWithDeviceKey(environment.localStore, { passphrase: "a wrong passphrase", deviceKey })).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(await hasMasterKeyWrappedWithDeviceKey(environment.localStore)).toBe(false);
  });

  it("包んだものを消すと、開けるキーを返さない", async () => {
    const { environment } = await newVaultWithWrappedKey();
    await forgetMasterKeyWrappedWithDeviceKey(environment.localStore);
    expect(await openMasterKeyWithDeviceKey(environment.localStore, deviceKey)).toBeNull();
  });

  it("別の vault の包んだものと入れ替わっていたら、その vault を開かない", async () => {
    const { environment } = await newVaultWithWrappedKey();
    const other = await newVaultWithWrappedKey();
    await environment.localStore.writeSetting("deviceKeyWrappedMasterKey", await other.environment.localStore.readSetting("deviceKeyWrappedMasterKey"));
    const key = await openMasterKeyWithDeviceKey(environment.localStore, deviceKey);
    await expect(reopenLocalVaultWithKeyOf(environment, key!)).rejects.toBeInstanceOf(VaultKeyMismatchError);
  });

  it("バックアップには入らず、戻したデバイスではパスフレーズだけで開く", async () => {
    const { environment, unlocked } = await newVaultWithWrappedKey();
    const backup = await exportBackup({ localStore: environment.localStore, repository: unlocked.repository, now: new Date() });
    const file = new Uint8Array(await new Blob(backup.parts as BlobPart[]).arrayBuffer());
    const restored = newEnvironment();
    await restoreBackup({ localStore: restored.localStore, file, passphrase: PASSPHRASE });
    expect(await hasMasterKeyWrappedWithDeviceKey(restored.localStore)).toBe(false);
  });
});
