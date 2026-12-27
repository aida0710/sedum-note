// AI が、たくさんのメモを 1 回で変えた記録。まとめて元に戻すのに使う（noteRepository.ts の undoBulkChange）。
// 本文は、変える前と後の履歴の版（noteVersions.ts）を指し、ほかの項目は前と後の値を持つ。
// メモの題が入るので、マスターキーで暗号化して置く。履歴の版と違い、このデバイスだけのもので、同期もバックアップもしない。

import { open, seal } from "../crypto/sealedBox";
import type { LocalStore, VersionChangedBy } from "../local/localStore";
import type { NoteFieldChange } from "./noteFieldChanges";

const BULK_CHANGES_BINDING = "settings:bulkChanges";
const BULK_CHANGES_NAME = "sealedBulkChanges";
// 残す記録の数。全部を 1 つの暗号文にしているので、増えるほど読み書きが重い。
export const MAX_BULK_CHANGES = 20;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type BulkChangedNote = {
  noteId: string;
  fields: NoteFieldChange[];
  // 本文を変えていなければ null。版の ID が null なら、何も書いていない本文。
  body: { versionIdBefore: string | null; versionIdAfter: string | null } | null;
};

export type BulkChange = {
  id: string;
  changedAt: string;
  changedBy: VersionChangedBy;
  // 変えたツールの名前（replace_text_in_notes など）。
  toolName: string;
  notes: BulkChangedNote[];
};

type BulkChangeHistoryDependencies = { localStore: LocalStore; masterKey: CryptoKey };

// 書くメソッドは、読んでから書くので、手元の保存の順番待ち（writeQueue）の中から呼ぶ。
export class BulkChangeHistory {
  readonly #dependencies: BulkChangeHistoryDependencies;

  constructor(dependencies: BulkChangeHistoryDependencies) {
    this.#dependencies = dependencies;
  }

  // 新しい順。
  async list(): Promise<BulkChange[]> {
    const { localStore, masterKey } = this.#dependencies;
    const sealed = await localStore.readSetting<Uint8Array>(BULK_CHANGES_NAME);
    return sealed ? JSON.parse(textDecoder.decode(await open(masterKey, sealed, BULK_CHANGES_BINDING))) as BulkChange[] : [];
  }

  async add(change: BulkChange): Promise<void> {
    await this.#write([change, ...await this.list()].slice(0, MAX_BULK_CHANGES));
  }

  async remove(id: string): Promise<void> {
    await this.#write((await this.list()).filter((change) => change.id !== id));
  }

  // メモを完全に削除したときに呼ぶ。
  async forgetNote(noteId: string): Promise<void> {
    const changes = await this.list();
    if (!changes.some(({ notes }) => notes.some((note) => note.noteId === noteId))) {
      return;
    }
    await this.#write(changes
      .map((change) => ({ ...change, notes: change.notes.filter((note) => note.noteId !== noteId) }))
      .filter(({ notes }) => notes.length > 0));
  }

  async #write(changes: BulkChange[]): Promise<void> {
    const { localStore, masterKey } = this.#dependencies;
    await localStore.writeSetting(BULK_CHANGES_NAME, await seal(masterKey, textEncoder.encode(JSON.stringify(changes)), BULK_CHANGES_BINDING));
  }
}
