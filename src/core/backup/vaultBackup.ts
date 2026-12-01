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
import { type BackupEntry, decodeBackup, encodeBackup, InvalidBackupError } from "./backupFile";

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
// 同期の設定は入れない（戻したあとで「設定」から足す）。記録はすべて「送っていない」にするので、
// あとで同期先を足すと、同期先の内容とマージされる。
type BackupRestoreInput = {
  localStore: LocalStore;
  file: Uint8Array;
  passphrase: string;
  // 進み具合は、手元に書いた記録と添付の数で数える。
  reportProgress?: ReportProgress;
};

export async function restoreBackup({ localStore, file, passphrase, reportProgress }: BackupRestoreInput): Promise<void> {
  const contents = decodeBackup(file);
  const masterKey = await unlockVault(contents.vault, passphrase);
  // 手元に書く前に確かめる（新しいアプリのバックアップを書いてから断ると、開けない vault が残る）。
  ensureDataFormatSupported(contents.vault.bodySchema, DATA_FORMAT_VERSION);
  await ensureEveryEntryOpens(masterKey, contents.entries);
  await localStore.clearEverything();
  await localStore.writeSetting("vault", contents.vault);
  // 項目の書き込みはデバイスの ID ごとに持つので、このデバイスの ID をここで決めて保存する。
  await localStore.writeSetting("deviceId", newRandomId());
  for (const [index, entry] of contents.entries.entries()) {
    reportProgress?.({ done: index, total: contents.entries.length });
    if (entry.kind === "record") {
      await localStore.putRecordEntry({ id: entry.id, sealed: entry.sealed, remoteEtag: null, waitingForPush: true });
    } else {
      await localStore.putBlob({ id: entry.id, sealed: entry.sealed, uploaded: false });
    }
  }
  reportProgress?.({ done: contents.entries.length, total: contents.entries.length });
}

// 壊れたバックアップ（保存先の不良や転送の途中で中身が変わったもの）を、手元に書く前に断る。
// 確かめずに書くと、開けない記録はロックを解除したときに読み飛ばされ、メモが減ったことに気づけない。
async function ensureEveryEntryOpens(masterKey: CryptoKey, entries: BackupEntry[]): Promise<void> {
  for (const entry of entries) {
    try {
      if (entry.kind === "record") {
        await openRecordPayload(masterKey, entry.id, entry.sealed);
      } else {
        await open(masterKey, entry.sealed, blobBinding(entry.id));
      }
    } catch (error) {
      if (error instanceof SealedBoxError || error instanceof InvalidRecordError) {
        throw new InvalidBackupError(`the backup contents are damaged (${entry.kind} ${entry.id})`);
      }
      throw error;
    }
  }
}
