// 最初の画面と設定の「同期」で、ほかのデバイスが書き出した同期の設定（ファイルか QR）を取り込む欄。
// 暗号化キーを入れると、設定を開いて同期先の欄に入れ、そのまま接続を確かめる。同じ暗号化キーを、参加にも使う。

import { Camera, QrCode, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { isSyncSetup, openSyncSetup } from "../../core/vault/syncSetupFile";
import { translate } from "../i18n/translate";
import { WrongSyncKeyError } from "../../core/vault/vaultDocument";
import { UserFacingError } from "../i18n/userFacingError";
import { FieldError, fieldErrorAttributes, useFocusOnFieldError } from "../shared/FieldError";
import { isImeKeyEvent } from "../shared/imeKeyEvent";
import { scrollIntoViewWhenShown } from "../shared/scrollIntoViewWhenShown";
import { useAsyncAction } from "../shared/useAsyncAction";
import { useForgetProblemsOnEdit } from "../shared/useForgetProblemsOnEdit";
import { SYNC_SETUP_FILE_EXTENSION } from "./syncSetupFileName";
import { QrCodeScannerDialog } from "./QrCodeScannerDialog";
import { canUseCamera, readQrCodeFromImage } from "./syncSetupQrCode";
import type { SyncTargetForm } from "./useSyncTargetForm";
import { ICON_SIZE } from "../shared/iconSizes";

const SETUP_KEY_FIELD_ID = "sync-setup-key";

export function SyncSetupImport({ form }: { form: SyncTargetForm }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const qrCodeInput = useRef<HTMLInputElement>(null);
  // 読み込んだ同期の設定の文書。暗号化キーを入れるまでは、中身は分からない。
  const [setup, setSetup] = useState<string | null>(null);
  const [syncKey, setSyncKey] = useState("");
  const [imported, setImported] = useState(false);

  const [scanning, setScanning] = useState(false);

  const importSetup = useAsyncAction(async () => {
    if (setup === null) {
      return;
    }
    const remoteConfig = await openSyncSetup(setup, syncKey);
    await form.applySyncSetup({ remoteConfig, syncKey });
    setImported(true);
    setSetup(null);
    setSyncKey("");
  });
  // 読んだ文字（ファイルの中身、QR の中身）を、同期の設定として受け取る。
  const take = useAsyncAction(async (readText: () => Promise<string | null>) => {
    setImported(false);
    setSetup(null);
    importSetup.clearError();
    const text = await readText();
    if (text === null) {
      throw new UserFacingError(translate("syncSetup.qrCodeNotFound"));
    }
    if (!isSyncSetup(text)) {
      throw new UserFacingError(translate("syncSetup.notSyncSetup"));
    }
    setSetup(text);
  });
  const readPicked = (isQrCode: boolean) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // 同じファイルを選び直しても、もう一度読めるようにする。
    event.target.value = "";
    if (file) {
      void take.run(() => (isQrCode ? readQrCodeFromImage(file) : file.text()));
    }
  };
  const canImport = !importSetup.busy && syncKey !== "";
  useForgetProblemsOnEdit(importSetup.clearError, [syncKey]);
  const isWrongKey = importSetup.error instanceof WrongSyncKeyError;
  useFocusOnFieldError(isWrongKey ? SETUP_KEY_FIELD_ID : null, importSetup.error);
  const keyProblem = isWrongKey ? importSetup.errorMessage : null;
  const message = take.errorMessage ?? (isWrongKey ? null : importSetup.errorMessage);
  return (
    <div className="sync-setup-import">
      <span className="hint">{translate("syncSetup.importHint")}</span>
      <div className="sync-setup-import-buttons">
        <button type="button" className="secondary-button" onClick={() => fileInput.current?.click()}><Upload size={ICON_SIZE.row} />{translate("syncSetup.pickFile")}</button>
        {canUseCamera() && (
          <button type="button" className="secondary-button" onClick={() => setScanning(true)}><Camera size={ICON_SIZE.row} />{translate("syncSetup.scanQrCode")}</button>
        )}
        <button type="button" className="secondary-button" onClick={() => qrCodeInput.current?.click()}><QrCode size={ICON_SIZE.row} />{translate("syncSetup.pickQrCodeImage")}</button>
        <input ref={fileInput} type="file" accept={`.${SYNC_SETUP_FILE_EXTENSION},application/json`} hidden aria-label={translate("syncSetup.pickFile")} onChange={readPicked(false)} />
        {/* カメラを使えないとき（許可しなかった、カメラの無い PC）のために、QR の写った画像からも読めるようにする。 */}
        <input ref={qrCodeInput} type="file" accept="image/*" hidden aria-label={translate("syncSetup.pickQrCodeImage")} onChange={readPicked(true)} />
      </div>
      {setup !== null && (
        <div ref={scrollIntoViewWhenShown} className="field">
          <p className="form-notice" role="status">{translate("syncSetup.loaded")}</p>
          <label htmlFor={SETUP_KEY_FIELD_ID}>{translate("syncTarget.syncKey")}</label>
          {/* この欄は最初の画面の大きなフォームの中にある。Enter は、画面全体の「作成／参加」ではなく、この欄の「取り込む」に使う。 */}
          <input id={SETUP_KEY_FIELD_ID} type="password" value={syncKey} onChange={(event) => setSyncKey(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false}
            {...fieldErrorAttributes(SETUP_KEY_FIELD_ID, keyProblem)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || isImeKeyEvent(event.nativeEvent)) {
                return;
              }
              event.preventDefault();
              if (canImport) {
                void importSetup.run(undefined);
              }
            }} />
          <FieldError fieldId={SETUP_KEY_FIELD_ID} message={keyProblem} />
          <div className="form-actions">
            {importSetup.busy && <span className="hint">{translate("syncTarget.checking")}</span>}
            <button type="button" className="secondary-button" disabled={!canImport} onClick={() => void importSetup.run(undefined)}>{translate("syncSetup.import")}</button>
          </div>
        </div>
      )}
      {scanning && (
        <QrCodeScannerDialog onClose={() => setScanning(false)}
          onPickQrCodeImage={() => { setScanning(false); qrCodeInput.current?.click(); }}
          onPickFile={() => { setScanning(false); fileInput.current?.click(); }}
          onRead={(text) => {
          setScanning(false);
          void take.run(() => Promise.resolve(text));
        }} />
      )}
      {imported && <p className="form-success" role="status">{translate("syncSetup.imported")}</p>}
      {message && <div ref={scrollIntoViewWhenShown} className="form-error" role="alert">{message}</div>}
    </div>
  );
}
