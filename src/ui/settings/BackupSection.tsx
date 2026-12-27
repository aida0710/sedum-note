// 設定の「バックアップ」の欄。メモ・ノートブック・添付を、暗号化したまま 1 つのファイルに書き出す。

import { useState } from "react";
import { translate } from "../i18n/translate";
import type { VaultSession } from "../session/useVaultSession";
import { ProgressStatus } from "../shared/ProgressStatus";
import { saveBackupFile } from "../shared/saveBackupFile";
import { useAsyncAction } from "../shared/useAsyncAction";

export function BackupSection({ session }: { session: VaultSession }) {
  const [result, setResult] = useState<{ noteCount: number; missingAttachmentCount: number } | null>(null);
  const exportToFile = useAsyncAction(async (_: undefined, { reportProgress }) => {
    setResult(null);
    const backup = await saveBackupFile(() => session.exportBackup(reportProgress));
    if (backup.isSaved) {
      setResult(backup);
    }
  });
  return (
    <section className="settings-section">
      <h2>{translate("settings.backup")}</h2>
      <p>{translate("settings.backupDescription")}</p>
      {exportToFile.errorMessage && <div className="form-error" role="alert">{exportToFile.errorMessage}</div>}
      {result && result.missingAttachmentCount > 0 && (
        <div className="form-error" role="alert">{translate("settings.backupMissingAttachments", { count: result.missingAttachmentCount })}</div>
      )}
      <div className="form-actions">
        {exportToFile.busy && <ProgressStatus label={translate("settings.backupExporting")} progress={exportToFile.progress} />}
        {result && <span className="form-success">{translate("settings.backupExported", { count: result.noteCount })}</span>}
        <button type="button" className="secondary-button" disabled={exportToFile.busy} onClick={() => void exportToFile.run(undefined)}>
          {translate("settings.backupExport")}
        </button>
      </div>
    </section>
  );
}
