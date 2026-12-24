// 設定: 指紋などの生体認証でロックを解除するか（Android のアプリだけに出す。このデバイスだけの設定）。オンにするときは、マスターキーを
// 包み直すために、パスフレーズを入れてもらう。

import { useCallback, useEffect, useState } from "react";
import { translate } from "../i18n/translate";
import { type BiometricKeyStatus, readBiometricKeyStatus } from "../platform/biometricKey";
import { readBiometricUnlockState, turnOffBiometricUnlock, turnOnBiometricUnlock } from "../session/biometricUnlock";
import { useCurrentSpaceId } from "../session/currentSpace";
import { PassphraseCheckForm } from "../session/PassphraseCheckForm";
import { ModalDialog } from "../shared/ModalDialog";
import { useAsyncAction } from "../shared/useAsyncAction";
import { SettingCheckboxRow } from "./SettingRow";

const HINT_MESSAGES = {
  ready: "biometricUnlock.hint", notEnrolled: "biometricUnlock.notEnrolled", unsupported: "biometricUnlock.unsupported",
} as const satisfies Record<BiometricKeyStatus["authentication"], string>;

export function BiometricUnlockSetting() {
  const spaceId = useCurrentSpaceId();
  const [authentication, setAuthentication] = useState<BiometricKeyStatus["authentication"] | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [asksPassphrase, setAsksPassphrase] = useState(false);
  const refresh = useCallback(async () => {
    setAuthentication((await readBiometricKeyStatus()).authentication);
    setEnabled((await readBiometricUnlockState(spaceId)) === "on");
  }, [spaceId]);
  // OS の設定で指紋を登録して戻ってきたときにも、読み直す。
  useEffect(() => {
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [refresh]);
  const turnOff = useAsyncAction(async () => {
    await turnOffBiometricUnlock();
    await refresh();
  });
  const finishTurningOn = () => {
    setAsksPassphrase(false);
    void refresh();
  };
  if (authentication === null) {
    return null;
  }
  return (
    <>
      <SettingCheckboxRow controlId="biometric-unlock" label={translate("settings.biometricUnlock")} hint={translate(HINT_MESSAGES[authentication])}
        checked={enabled} disabled={turnOff.busy || (authentication !== "ready" && !enabled)}
        onChange={(turnsOn) => (turnsOn ? setAsksPassphrase(true) : void turnOff.run(undefined))} />
      {turnOff.errorMessage && <div className="form-error" role="alert">{turnOff.errorMessage}</div>}
      {asksPassphrase && (
        <ModalDialog label={translate("settings.biometricUnlock")} description={translate("biometricUnlock.turnOnDescription")} onClose={() => setAsksPassphrase(false)}>
          <PassphraseCheckForm submitPassphrase={(passphrase) => turnOnBiometricUnlock({ spaceId, passphrase })} submitLabel={translate("biometricUnlock.turnOn")}
            onAccepted={finishTurningOn} onCancel={() => setAsksPassphrase(false)} />
        </ModalDialog>
      )}
    </>
  );
}
