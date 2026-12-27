// 設定: ゴミ箱のメモを、日数がたったら完全に削除するか。
// 有効にしたときと日数を変えたときは、すぐに削除が走る。その時点で消えるメモがあれば、件数を出して確かめてから決める。

import { useState } from "react";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { expiredTrashNotes } from "../../core/notes/trashRetention";
import { translate } from "../i18n/translate";
import { TRASH_RETENTION_DAYS_RANGE, updateDevicePreferences, useDevicePreferences } from "../preferences/devicePreferences";
import { useDialogs } from "../shared/DialogProvider";
import { SettingNumberRow } from "./SettingNumberRow";
import { SettingCheckboxRow } from "./SettingRow";

// 自動削除を有効にしたときに、最初に入れておく日数。
const INITIAL_RETENTION_DAYS = 30;

export function TrashSection({ repository }: { repository: NoteRepository }) {
  const { trashRetentionDays } = useDevicePreferences();
  const dialogs = useDialogs();
  // 有効にしたときに入れる日数。オフにする前に決めた日数があれば、それに戻す。
  const [daysToTurnOn, setDaysToTurnOn] = useState(trashRetentionDays ?? INITIAL_RETENTION_DAYS);

  // この日数で決めると、いま消えるメモがあれば、その件数を出して確かめる。
  const applyRetentionDays = async (days: number) => {
    const expiredCount = expiredTrashNotes(repository.notes(), days, new Date()).length;
    const accepted = expiredCount === 0 || await dialogs.confirm({
      message: translate("trash.removeExpiredConfirm", { days, count: expiredCount }),
      confirmLabel: translate("trash.removeExpiredConfirmLabel"),
      danger: true,
    });
    if (accepted) {
      setDaysToTurnOn(days);
      updateDevicePreferences({ trashRetentionDays: days });
    }
  };
  return (
    <section className="settings-section">
      <h2>{translate("settings.trash")}</h2>
      <SettingCheckboxRow controlId="trash-auto-delete" label={translate("trash.autoDelete")} hint={translate("trash.autoDeleteDescription")} checked={trashRetentionDays !== null}
        onChange={(checked) => (checked ? void applyRetentionDays(daysToTurnOn) : updateDevicePreferences({ trashRetentionDays: null }))} />
      {trashRetentionDays !== null && (
        <SettingNumberRow controlId="trash-retention-days" label={translate("trash.retentionDays")} hint={translate("trash.retentionDaysHint", { days: trashRetentionDays })}
          value={trashRetentionDays} range={TRASH_RETENTION_DAYS_RANGE} invalidMessage={translate("trash.retentionDaysInvalid", TRASH_RETENTION_DAYS_RANGE)}
          onSave={(days) => void applyRetentionDays(days)} />
      )}
    </section>
  );
}
