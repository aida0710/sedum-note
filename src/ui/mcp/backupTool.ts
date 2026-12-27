// すべてのメモのバックアップを作る MCP のツール。中身は AI に渡さず、保存する場所はアプリの保存の画面で利用者が選ぶ。

import { ALWAYS_CURRENT, type NoteTool } from "../noteTools/noteTool";
import { objectSchema } from "../noteTools/toolArguments";
import type { SavedBackup } from "../shared/saveBackupFile";

export function backupTool(saveBackup: () => Promise<SavedBackup>): NoteTool {
  return {
    name: "create_backup",
    title: "Create a backup",
    description: "Makes an encrypted backup file of all notes, notebooks and attachments. The app shows a save dialog, and the call waits until the user chooses where to save it. saved is false when the user cancels. The contents are not returned.",
    // メモを変えないので、読むツールと同じに扱う（保存の画面が出ている間、ほかの変更を待たせない）。
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({}),
    prepare: async () => ({
      preview: { kind: "createBackup" },
      isCurrent: ALWAYS_CURRENT,
      run: async () => {
        const { isSaved, noteCount, missingAttachmentCount } = await saveBackup();
        return { saved: isSaved, noteCount, missingAttachmentCount };
      },
    }),
  };
}
