import { Fingerprint } from "lucide-react";
import { useState } from "react";
import { WrongPassphraseError } from "../../core/vault/vaultDocument";
import { translate } from "../i18n/translate";
import { spaceDisplayName } from "../session/spaceDisplayName";
import { selectSpace, useSpaceRegistry } from "../session/spaceRegistry";
import type { VaultSession } from "../session/useVaultSession";
import { WipeDeviceDataButton } from "../session/WipeDeviceDataButton";
import { useAsyncAction } from "../shared/useAsyncAction";
import { useForgetProblemsOnEdit } from "../shared/useForgetProblemsOnEdit";
import { preventSubmitByImeKey } from "../shared/imeKeyEvent";
import { updateDevicePreferences, useDevicePreferences } from "../preferences/devicePreferences";
import { EntryBrand } from "./EntryBrand";
import { useBiometricUnlock } from "./useBiometricUnlock";
import { FieldError, fieldErrorAttributes, useFocusOnFieldError } from "../shared/FieldError";
import { DisclosureChevron } from "../shared/DisclosureChevron";
import { ICON_SIZE } from "../shared/iconSizes";

const PASSPHRASE_FIELD_ID = "unlock-passphrase";

export function UnlockScreen({ session, spaceId }: { session: VaultSession; spaceId: string }) {
  const { spaces } = useSpaceRegistry();
  const [passphrase, setPassphrase] = useState("");
  const action = useAsyncAction(session.unlock);
  const biometricUnlock = useBiometricUnlock(session, spaceId);
  const clearProblems = () => {
    action.clearError();
    biometricUnlock.clearError();
  };
  useForgetProblemsOnEdit(clearProblems, [passphrase]);
  const { customCss, customCssEnabled } = useDevicePreferences();
  // パスフレーズの間違いは欄の下に出し、欄の文字を選んで打ち直せるようにする。ほかの失敗はフォームの下に出す。
  const isWrongPassphrase = action.error instanceof WrongPassphraseError;
  useFocusOnFieldError(isWrongPassphrase ? PASSPHRASE_FIELD_ID : null, action.error);
  const passphraseProblem = isWrongPassphrase ? action.errorMessage : null;
  const formProblem = (isWrongPassphrase ? null : action.errorMessage) ?? biometricUnlock.errorMessage;
  const busy = action.busy || biometricUnlock.busy;
  return (
    <div className="entry unlock-entry">
      <form className="entry-card" onKeyDown={preventSubmitByImeKey} onSubmit={(event) => { event.preventDefault(); void action.run(passphrase); }}>
        <EntryBrand />
        <h1>{translate("unlock.title")}</h1>
        <p className="description">{translate("unlock.description")}</p>
        {biometricUnlock.state === "stopped" && <p className="description" role="status">{translate("biometricUnlock.stopped")}</p>}
        {spaces.length > 1 && (
          <div className="field">
            <label htmlFor="unlock-space">{translate("space.label")}</label>
            <select id="unlock-space" value={spaceId} onChange={(event) => selectSpace(event.target.value)}>
              {spaces.map((space) => <option key={space.id} value={space.id}>{spaceDisplayName(space)}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor={PASSPHRASE_FIELD_ID}>{translate("setup.passphrase")}</label>
          <input id={PASSPHRASE_FIELD_ID} type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="current-password" autoFocus required
            {...fieldErrorAttributes(PASSPHRASE_FIELD_ID, passphraseProblem)} />
          <FieldError fieldId={PASSPHRASE_FIELD_ID} message={passphraseProblem} />
        </div>
        {formProblem && <div className="form-error" role="alert">{formProblem}</div>}
        {customCssEnabled && customCss.trim() !== "" && (
          <label className="checkbox-line">
            <input type="checkbox" checked={false} onChange={() => updateDevicePreferences({ customCssEnabled: false })} />
            {translate("unlock.turnOffCustomCss")}
          </label>
        )}
        <details>
          <summary><DisclosureChevron />{translate("wipe.forgotPassphrase")}</summary>
          <p className="description">{translate("wipe.forgotPassphraseDescription")}</p>
          <WipeDeviceDataButton session={session} />
        </details>
        {/* ボタンの行は、カードの下の端に固定する（.entry-card > .form-actions）ので、いちばん後ろに置く。 */}
        <div className="form-actions">
          {action.busy && <span className="hint">{translate("unlock.working")}</span>}
          {biometricUnlock.state === "on" && (
            <button className="secondary-button biometric-unlock-button" type="button" disabled={busy} onClick={biometricUnlock.run}>
              <Fingerprint size={ICON_SIZE.row} aria-hidden="true" />{translate("biometricUnlock.unlock")}
            </button>
          )}
          <button className="primary-button" type="submit" disabled={busy}>{translate("unlock.submit")}</button>
        </div>
      </form>
    </div>
  );
}
