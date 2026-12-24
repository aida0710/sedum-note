// ロック解除の画面で、指紋などの生体認証での解除を動かす hook。設定でオンにしてあるスペースでだけ使える。
// アプリを開いたとき・操作が無くてロックしたあとは、ボタンを押さなくても生体認証の画面を出す。利用者が自分でロックした直後には
// 出さない（ロックしたのに、すぐ開く画面が出ないように）。

import { useEffect, useRef, useState } from "react";
import { BiometricKeyError } from "../platform/biometricKey";
import { type BiometricUnlockState, readBiometricUnlockState } from "../session/biometricUnlock";
import type { VaultSession } from "../session/useVaultSession";
import { useAsyncAction } from "../shared/useAsyncAction";

export type BiometricUnlock = {
  state: BiometricUnlockState;
  run: () => void;
  busy: boolean;
  // 失敗の文。利用者が生体認証をやめたときは、失敗ではないので null。
  errorMessage: string | null;
  clearError: () => void;
};

export function useBiometricUnlock(session: VaultSession, spaceId: string): BiometricUnlock {
  const [state, setState] = useState<BiometricUnlockState>("off");
  useEffect(() => {
    void readBiometricUnlockState(spaceId).then(setState);
  }, [spaceId]);

  const { run, busy, error, errorMessage, clearError } = useAsyncAction<void>(session.unlockWithBiometrics);
  // run は描くたびに作り直されるので、最新のものを ref で持つ。
  const runRef = useRef(run);
  runRef.current = run;
  const promptedRef = useRef(false);
  const promptsByItself = state === "on" && session.lockCause !== "user";
  useEffect(() => {
    if (!promptsByItself) {
      return;
    }
    // 裏にある間は、OS が生体認証の画面を出さない。画面に戻ったときに出す。
    const promptOnceWhenShown = () => {
      if (document.visibilityState === "visible" && !promptedRef.current) {
        promptedRef.current = true;
        void runRef.current();
      }
    };
    promptOnceWhenShown();
    document.addEventListener("visibilitychange", promptOnceWhenShown);
    return () => document.removeEventListener("visibilitychange", promptOnceWhenShown);
  }, [promptsByItself]);

  const canceled = error instanceof BiometricKeyError && error.failure === "canceled";
  return { state, run: () => void run(), busy, errorMessage: canceled ? null : errorMessage, clearError };
}
