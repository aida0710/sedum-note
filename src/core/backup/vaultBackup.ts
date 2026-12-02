// このデバイスのメモ・ノートブック・添付を 1 つのバックアップに書き出す・バックアップから戻す。

import { newRandomId } from "../crypto/randomId";
import { open, SealedBoxError } from "../crypto/sealedBox";
import type { LocalStore } from "../local/localStore";
import type { NoteRepository } from "../notes/noteRepository";
import { InvalidRecordError, openRecordPayload } from "../notes/recordCodec";
import type { ReportProgress } from "../progress/taskProgress";
import { DATA_FORMAT_VERSION, ensureDataFormatSupported } from "../format/dataFormat";
import { blobBinding } from "../sync/remoteLayout";
import { unlockVault, type VaultDocument } from "../vault/vaultDocument";
import { type BackupEntry, DamagedBackupError, decodeBackup, encodeBackup } from "./backupFile";

export type BackupExport = {
  // ファイルに書く順の部品。
  parts: Uint8Array[];
  noteCount: number;
  // 同期先から取れず、バックアップに入らなかった添付の数（このデバイスで一度も開いていないもの）。
  missingAttachmentCount: number;
};

type BackupExportInput = {
  localStore: LocalStore;
  repository: NoteRepository;
  now: Date;
  // 進み具合は、バックアップに入れる記録と添付の数で数える（手元に無い添付は同期先から取るので、添付の数で時間が決まる）。
  reportProgress?: ReportProgress;
};

export async function exportBackup({ localStore, repository, now, reportProgress }: BackupExportInput): Promise<BackupExport> {
  await repository.flush();
  const vault = await localStore.readSetting<VaultDocument>("vault");
  if (!vault) {
    throw new Error("there is no vault to back up");
  }
  // 添付は開いたときに同期先から取るので、手元に無いものを先に取っておく。
  let missingAttachmentCount = 0;
  const attachmentIds = new Set(repository.notes().flatMap((note) => note.content.attachments.map((attachment) => attachment.id)));
  const entries: BackupEntry[] = (await localStore.listRecordEntries()).map((entry) => ({ kind: "record", id: entry.id, sealed: entry.sealed }));
  const total = entries.length + attachmentIds.size;
  reportProgress?.({ done: entries.length, total });
  for (const id of attachmentIds) {
    if (!(await localStore.getBlob(id))) {
      await repository.readAttachment(id).catch(() => null);
    }
    const blob = await localStore.getBlob(id);
    if (blob) {
      entries.push({ kind: "blob", id, sealed: blob.sealed });
    } else {
      missingAttachmentCount += 1;
    }
    reportProgress?.({ done: entries.length + missingAttachmentCount, total });
  }
  return {
    parts: encodeBackup({ vault, createdAt: now.toISOString(), entries }),
    noteCount: repository.notes().length,
    missingAttachmentCount,
  };
}

// 空のデバイスに、バックアップの中身を入れる。パスフレーズが違えば WrongPassphraseError を投げ、何も書かない。
// 開けない記録か添付があれば、何も書かずに DamagedBackupError を投げる。skipsUnreadableEntries を付けて呼び直すと、
// 開けるものだけを入れる（入れなかった数を返す）。
// 同期の設定は入れない（戻したあとで「設定」から足す）。記録はすべて「送っていない」にするので、
// あとで同期先を足すと、同期先の内容とマージされる。
type BackupRestoreInput = {
  localStore: LocalStore;
  file: Uint8Array;
  passphrase: string;
  skipsUnreadableEntries?: boolean;
  // 進み具合は、手元に書いた記録と添付の数で数える。
  reportProgress?: ReportProgress;
};

export type BackupRestore = {
  // 開けずに入れなかった記録と添付の数。
  skippedEntryCount: number;
};

export async function restoreBackup({ localStore, file, passphrase, skipsUnreadableEntries = false, reportProgress }: BackupRestoreInput): Promise<BackupRestore> {
  const contents = decodeBackup(file);
  const masterKey = await unlockVault(contents.vault, passphrase);
  // 手元に書く前に確かめる（新しいアプリのバックアップを書いてから断ると、開けない vault が残る）。
  ensureDataFormatSupported(contents.vault.bodySchema, DATA_FORMAT_VERSION);
  // 開けない記録をそのまま書くと、ロックを解除したときに読み飛ばされ、メモが減ったことに気づけない。
  const readableEntries = await entriesThatOpen(masterKey, contents.entries);
  const skippedEntryCount = contents.entries.length - readableEntries.length;
  if (skippedEntryCount > 0 && !skipsUnreadableEntries) {
    throw new DamagedBackupError(skippedEntryCount, contents.entries.length);
  }
  await localStore.clearEverything();
  await localStore.writeSetting("vault", contents.vault);
  // 項目の書き込みはデバイスの ID ごとに持つので、このデバイスの ID をここで決めて保存する。
  await localStore.writeSetting("deviceId", newRandomId());
  for (const [index, entry] of readableEntries.entries()) {
    reportProgress?.({ done: index, total: readableEntries.length });
    if (entry.kind === "record") {
      await localStore.putRecordEntry({ id: entry.id, sealed: entry.sealed, remoteEtag: null, waitingForPush: true });
    } else {
      await localStore.putBlob({ id: entry.id, sealed: entry.sealed, uploaded: false });
    }
  }
  reportProgress?.({ done: readableEntries.length, total: readableEntries.length });
  return { skippedEntryCount };
}

async function entriesThatOpen(masterKey: CryptoKey, entries: BackupEntry[]): Promise<BackupEntry[]> {
  const readableEntries: BackupEntry[] = [];
  for (const entry of entries) {
    try {
      if (entry.kind === "record") {
        await openRecordPayload(masterKey, entry.id, entry.sealed);
      } else {
        await open(masterKey, entry.sealed, blobBinding(entry.id));
      }
      readableEntries.push(entry);
    } catch (error) {
      if (!(error instanceof SealedBoxError || error instanceof InvalidRecordError)) {
        throw error;
      }
    }
  }
  return readableEntries;
}
