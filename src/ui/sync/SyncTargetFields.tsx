// 同期先の入力欄、「接続を確認」のボタン、確かめた結果の知らせ、暗号化キーの入力。
// 最初の画面と、設定の同期の欄で使う。

import { isWebDavConfig } from "../../core/remote/remoteConfig";
import type { SyncTargetCheck } from "../../core/vault/syncTarget";
import { translate } from "../i18n/translate";
import { CorsGuide } from "../shared/CorsGuide";
import { FieldError, fieldErrorAttributes, type InputProblem, problemMessageOf } from "../shared/FieldError";
import { RemoteConfigFields } from "../shared/RemoteConfigFields";
import { scrollIntoViewWhenShown } from "../shared/scrollIntoViewWhenShown";
import { NewSyncKeyChoice } from "./NewSyncKeyChoice";
import { EXISTING_SYNC_KEY_FIELD_ID, NEW_SYNC_KEY_FIELD_ID, type SyncTargetForm } from "./useSyncTargetForm";

const EXISTING_SYNC_KEY_HINT_ID = `${EXISTING_SYNC_KEY_FIELD_ID}-hint`;

type SyncTargetFieldsProps = {
  form: SyncTargetForm;
  // 保存や参加で見つかった誤り。暗号化キーの欄の誤りだけを、その欄の下に出す（ほかは呼び出し側が出す）。
  problem: InputProblem | null;
  // 設定の画面（このデバイスに既にメモがある）で使うときに渡す。確かめた既存のメモが、このデバイスのメモと
  // 同じものかを返す。同じなら暗号化キーは要らず、別のものなら同期先にできない。
  isOwnVault?: (check: SyncTargetCheck) => boolean;
};

// 確かめた既存のメモと、このデバイスとの関係。
type ExistingVaultRelation = "join" | "own" | "other";

export function SyncTargetFields({ form, problem, isOwnVault }: SyncTargetFieldsProps) {
  const { checked } = form;
  const message = form.inputProblem ?? form.check.errorMessage;
  return (
    <>
      <RemoteConfigFields value={form.remoteConfig} onChange={form.changeRemoteConfig} />
      <CorsGuide remoteConfig={form.remoteConfig} />
      {message && <div ref={scrollIntoViewWhenShown} className="form-error" role="alert">{message}</div>}
      <div className="form-actions">
        {form.check.busy && <span className="hint">{translate("syncTarget.checking")}</span>}
        <button type="button" className="secondary-button" disabled={form.check.busy} onClick={() => void form.check.run({})}>
          {translate("syncTarget.check")}
        </button>
      </div>
      {checked && <SyncTargetResult form={form} checked={checked} problem={problem} relation={isOwnVault === undefined ? "join" : isOwnVault(checked) ? "own" : "other"} />}
    </>
  );
}

type SyncTargetResultProps = Pick<SyncTargetFieldsProps, "form" | "problem"> & { checked: SyncTargetCheck; relation: ExistingVaultRelation };

function SyncTargetResult({ form, checked, problem, relation }: SyncTargetResultProps) {
  const { inspected } = checked;
  if (inspected.state === "incomplete") {
    return <div ref={scrollIntoViewWhenShown} className="form-error" role="alert">{translate("syncTarget.incomplete")}</div>;
  }
  if (inspected.state === "existing" && relation === "other") {
    return <div ref={scrollIntoViewWhenShown} className="form-error" role="alert">{translate("syncTarget.otherVault")}</div>;
  }
  if (inspected.state === "existing") {
    const syncKeyProblem = problemMessageOf(problem, EXISTING_SYNC_KEY_FIELD_ID);
    return (
      <div ref={scrollIntoViewWhenShown} className="sync-target-result" role="status">
        <p className="form-notice">
          {checked.foundFolderAutomatically && !isWebDavConfig(checked.remoteConfig)
            ? translate("syncTarget.existingInFoundFolder", { folder: checked.remoteConfig.prefix })
            : translate("syncTarget.existing")}
        </p>
        {relation === "own" ? <p className="hint">{translate("syncTarget.ownVault")}</p> : (
          <div className="field">
            <label htmlFor={EXISTING_SYNC_KEY_FIELD_ID}>{translate("syncTarget.syncKey")}</label>
            <input id={EXISTING_SYNC_KEY_FIELD_ID} type="password" value={form.existingSyncKey} onChange={(event) => form.setExistingSyncKey(event.target.value)}
              autoComplete="off" autoCapitalize="off" spellCheck={false} {...fieldErrorAttributes(EXISTING_SYNC_KEY_FIELD_ID, syncKeyProblem, EXISTING_SYNC_KEY_HINT_ID)} />
            <span className="hint" id={EXISTING_SYNC_KEY_HINT_ID}>{translate("syncTarget.syncKeyHint")}</span>
            <FieldError fieldId={EXISTING_SYNC_KEY_FIELD_ID} message={syncKeyProblem} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div ref={scrollIntoViewWhenShown} className="sync-target-result" role="status">
      <p className="form-notice">{translate("syncTarget.empty")}</p>
      {checked.otherVaultFolders.length > 0 && (
        <div className="found-folders">
          <p className="hint">{translate("syncTarget.foundElsewhere")}</p>
          {/* 見つけた場所は全部並べる（多ければ、枠の中で送る）。確かめている間は、続けて押せないようにする。 */}
          <div className="found-folder-list">
            {checked.otherVaultFolders.map((folder) => {
              const label = translate("syncTarget.useFolder", { folder: folder === "" ? translate("syncTarget.bucketRoot") : folder });
              return (
                <button key={folder} type="button" className="secondary-button" title={label} disabled={form.check.busy} onClick={() => void form.check.run({ folder })}>
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <NewSyncKeyChoice inputId={NEW_SYNC_KEY_FIELD_ID} value={form.newSyncKey} onChange={form.setNewSyncKey} problem={problemMessageOf(problem, NEW_SYNC_KEY_FIELD_ID)} />
    </div>
  );
}
