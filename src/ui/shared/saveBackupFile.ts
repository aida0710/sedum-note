// バックアップを作り、利用者の選んだ場所に保存する（設定の「バックアップ」の欄と、MCP の create_backup）。

import type { BackupExport } from "../../core/backup/vaultBackup";
import { fileNameDate } from "../platform/fileNameDate";
import { BACKUP_FILE_EXTENSION, saveFile } from "../platform/saveFile";

// 保存する場所を選ぶのをやめたら、isSaved は false。
export type SavedBackup = { isSaved: boolean } & Pick<BackupExport, "noteCount" | "missingAttachmentCount">;

export async function saveBackupFile(createBackup: () => Promise<BackupExport>): Promise<SavedBackup> {
  const { parts, noteCount, missingAttachmentCount } = await createBackup();
  const isSaved = await saveFile({ suggestedName: backupFileName(new Date()), parts, mimeType: "application/octet-stream" });
  return { isSaved, noteCount, missingAttachmentCount };
}

// 例: sedum-note-backup-20261111.sedumbackup
function backupFileName(now: Date): string {
  return `sedum-note-backup-${fileNameDate(now)}.${BACKUP_FILE_EXTENSION}`;
}
