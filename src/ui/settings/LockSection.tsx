// 設定の「ロック」の欄。このデバイスのメモを、パスフレーズを入れるまで開けない状態にする。操作が無いときに自動でロックする時間と、
// 生体認証でロックを解除するか（Android のアプリだけ）も、ここで決める。

import { translate } from "../i18n/translate";
import { hasBiometricKeyBridge } from "../platform/biometricKey";
import type { VaultSession } from "../session/useVaultSession";
import { BiometricUnlockSetting } from "./BiometricUnlockSetting";
import { InactivityLockSetting } from "./InactivityLockSetting";

export function LockSection({ session }: { session: VaultSession }) {
  return (
    <section className="settings-section">
      <h2>{translate("settings.lock")}</h2>
      <p>{translate("settings.lockDescription")}</p>
      <div className="form-actions"><button type="button" className="secondary-button" onClick={() => void session.lock("user")}>{translate("settings.lockNow")}</button></div>
      <InactivityLockSetting />
      {hasBiometricKeyBridge() && <BiometricUnlockSetting />}
    </section>
  );
}
