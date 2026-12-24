// Android のアプリで、指紋などの生体認証に通らないと使えないキー（Android Keystore）で、バイト列を包む・開く。
// ネイティブ側（BiometricKeyBridge.kt）と、JSON のメッセージで話す。ほかの環境には窓口が無い。

import { base64ToBytes, bytesToBase64 } from "../../core/crypto/base64";
import { newRandomId } from "../../core/crypto/randomId";
import type { DeviceKey } from "../../core/vault/deviceKeyUnlock";
import { translate } from "../i18n/translate";

// BiometricKeyBridge.kt の BIOMETRIC_KEY_BRIDGE_NAME と揃える。
const BIOMETRIC_KEY_BRIDGE_NAME = "SedumNoteBiometricKey";

// androidx.webkit の WebMessageListener が、画面に置くもの。
type NativeBiometricKeyBridge = {
  postMessage: (message: string) => void;
  addEventListener: (type: "message", listener: (event: MessageEvent<string>) => void) => void;
  removeEventListener: (type: "message", listener: (event: MessageEvent<string>) => void) => void;
};

export type BiometricKeyStatus = {
  // ready は使える、notEnrolled は指紋などを端末に登録していない、unsupported は端末か OS が対応していない。
  authentication: "ready" | "notEnrolled" | "unsupported";
  // invalidated は、端末に登録した指紋などが変わって、OS がキーを使えなくした状態。
  key: "absent" | "usable" | "invalidated";
};

// canceled は利用者がやめた・時間切れ、lockedOut は失敗が続いて OS が生体認証を止めた、keyUnusable はキーが無いか使えなくなった。
export type BiometricKeyFailure = "canceled" | "lockedOut" | "keyUnusable" | "failed";

export class BiometricKeyError extends Error {
  readonly failure: BiometricKeyFailure;

  constructor(failure: BiometricKeyFailure, detail: string) {
    super(detail === "" ? failure : detail);
    this.name = "BiometricKeyError";
    this.failure = failure;
  }
}

function nativeBridge(): NativeBiometricKeyBridge | null {
  return (window as unknown as Record<string, NativeBiometricKeyBridge | undefined>)[BIOMETRIC_KEY_BRIDGE_NAME] ?? null;
}

export function hasBiometricKeyBridge(): boolean {
  return nativeBridge() !== null;
}

type BiometricKeyRequest =
  | { command: "readStatus" | "createKey" | "deleteKey" }
  | { command: "wrap"; bytes: string }
  | { command: "unwrap"; bytes: string; title: string; cancelLabel: string };

type BiometricKeyReply<Result> = { requestId: string } & ({ result: Result } | { failure: BiometricKeyFailure; detail: string });

// ネイティブ側は、どの頼みにも必ず 1 回返事をする（生体認証の画面を閉じたときも）ので、時間では打ち切らない。
function request<Result>(message: BiometricKeyRequest): Promise<Result> {
  const bridge = nativeBridge();
  if (bridge === null) {
    return Promise.reject(new BiometricKeyError("failed", "there is no biometric key bridge"));
  }
  const requestId = newRandomId();
  return new Promise((resolve, reject) => {
    const receiveReply = (event: MessageEvent<string>) => {
      const reply = JSON.parse(event.data) as BiometricKeyReply<Result>;
      if (reply.requestId !== requestId) {
        return;
      }
      bridge.removeEventListener("message", receiveReply);
      if ("failure" in reply) {
        reject(new BiometricKeyError(reply.failure, reply.detail));
      } else {
        resolve(reply.result);
      }
    };
    bridge.addEventListener("message", receiveReply);
    bridge.postMessage(JSON.stringify({ ...message, requestId }));
  });
}

export function readBiometricKeyStatus(): Promise<BiometricKeyStatus> {
  return request({ command: "readStatus" });
}

// 前に作ったキーがあれば置き換える（前のキーで包んだものは開けなくなる）。
export async function createBiometricKey(): Promise<void> {
  await request({ command: "createKey" });
}

export async function deleteBiometricKey(): Promise<void> {
  await request({ command: "deleteKey" });
}

// 包むのに認証は要らない。開くときに、OS の生体認証の画面が出る。
export const biometricKey: DeviceKey = {
  wrap: async (plaintext) => {
    const { bytes } = await request<{ bytes: string }>({ command: "wrap", bytes: bytesToBase64(plaintext) });
    return base64ToBytes(bytes);
  },
  unwrap: async (wrapped) => {
    const { bytes } = await request<{ bytes: string }>({
      command: "unwrap", bytes: bytesToBase64(wrapped), title: translate("biometricUnlock.promptTitle"), cancelLabel: translate("biometricUnlock.usePassphrase"),
    });
    return base64ToBytes(bytes);
  },
};
