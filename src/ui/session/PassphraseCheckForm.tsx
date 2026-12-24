// パスフレーズを入れて進めるフォーム。取り返しのつかない操作の前の確認（PassphraseConfirmProvider.tsx）と、生体認証での
// ロック解除をオンにするとき（settings/BiometricUnlockSetting.tsx）に出す。

import { useId, useState } from "react";
import { WrongPassphraseError } from "../../core/vault/vaultDocument";
import { FieldError, fieldErrorAttributes, useFocusOnFieldError } from "../shared/FieldError";
import { translate } from "../i18n/translate";
import { preventSubmitByImeKey } from "../shared/imeKeyEvent";
import { useAsyncAction } from "../shared/useAsyncAction";

type PassphraseCheckFormProps = {
  // 入れたパスフレーズで進める。違えば WrongPassphraseError で失敗する（確かめるだけなら、VaultSession の verifyPassphrase）。
  submitPassphrase: (passphrase: string) => Promise<void>;
  submitLabel: string;
  // 戻せない操作の前の確認か。決めるボタンを赤くする。
  danger?: boolean;
  // パスフレーズが合っていて、submitPassphrase が済んだとき。
  onAccepted: () => void;
  onCancel?: () => void;
};

export function PassphraseCheckForm({ submitPassphrase, submitLabel, danger = false, onAccepted, onCancel }: PassphraseCheckFormProps) {
  const [passphrase, setPassphrase] = useState("");
  const check = useAsyncAction(submitPassphrase);
  const inputId = useId();
  // パスフレーズの間違いは欄の下に出して打ち直せるようにし、ほかの失敗はフォームの下に出す。
  const isWrongPassphrase = check.error instanceof WrongPassphraseError;
  useFocusOnFieldError(isWrongPassphrase ? inputId : null, check.error);
  const passphraseProblem = isWrongPassphrase ? check.errorMessage : null;
  const formProblem = isWrongPassphrase ? null : check.errorMessage;
  const submit = async () => {
    if (await check.run(passphrase)) {
      onAccepted();
    }
  };
  return (
    <form className="dialog-form" onKeyDown={preventSubmitByImeKey} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="field">
        <label htmlFor={inputId}>{translate("setup.passphrase")}</label>
        <input id={inputId} type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="current-password" autoFocus required
          {...fieldErrorAttributes(inputId, passphraseProblem)} />
        <FieldError fieldId={inputId} message={passphraseProblem} />
      </div>
      {formProblem && <div className="form-error" role="alert">{formProblem}</div>}
      <div className="form-actions">
        {check.busy && <span className="hint">{translate("lock.checking")}</span>}
        {onCancel && <button type="button" className="secondary-button" onClick={onCancel}>{translate("common.cancel")}</button>}
        <button type="submit" className={danger ? "danger-button filled" : "primary-button"} disabled={check.busy}>{submitLabel}</button>
      </div>
    </form>
  );
}
