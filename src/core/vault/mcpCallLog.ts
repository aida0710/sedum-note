// MCP のクライアントが、いつ何を読み書きしたかの記録。あとから利用者が見返すためのもの。
// メモの題が入るので、マスターキーで暗号化して置く。このデバイスだけのもので、同期もバックアップもしない。

import { open, seal } from "../crypto/sealedBox";
import type { LocalStore } from "../local/localStore";

const MCP_CALL_LOG_BINDING = "settings:mcpCallLog";
const MCP_CALL_LOG_NAME = "sealedMcpCallLog";
// 残す記録の数。全部を 1 つの暗号文にしているので、増えるほど読み書きが重い。
export const MAX_MCP_CALL_RECORDS = 1_000;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// done: 行った。failed: 失敗した（引数の誤りなど）。rejected: 利用者が許可しなかったか、答えなかった。
export type McpCallOutcome = "done" | "failed" | "rejected";

// Preview は、画面が決める操作の中身の形（ui/noteTools/noteTool.ts の NoteToolPreview）。ここでは中身を見ずに、そのまま残す。
export type McpCallRecord<Preview> = {
  id: string;
  calledAt: string;
  // クライアントを消したあとも分かるように、そのときの名前を残す。
  clientName: string;
  toolName: string;
  // 引数の誤りなどで、何をするかが決まる前に終わった呼び出しは null。
  preview: Preview | null;
  outcome: McpCallOutcome;
};

type McpCallLogInput<Preview> = {
  localStore: LocalStore;
  masterKey: CryptoKey;
  // 記録が変わるたびに、新しい順の一覧を渡す。
  show: (records: McpCallRecord<Preview>[]) => void;
};

export class McpCallLog<Preview> {
  readonly #input: McpCallLogInput<Preview>;
  #records: McpCallRecord<Preview>[] = [];
  #loading: Promise<void> | null = null;
  #isLoaded = false;
  #isWriting = false;
  #hasUnwritten = false;

  constructor(input: McpCallLogInput<Preview>) {
    this.#input = input;
  }

  // 何度呼んでも、読み込むのは 1 回だけ。読み込みが済むまでに足した記録は、読み込んだ記録の前に並べてから書く。
  load(): Promise<void> {
    this.#loading ??= this.#readStored();
    return this.#loading;
  }

  async #readStored(): Promise<void> {
    const { localStore, masterKey } = this.#input;
    const sealed = await localStore.readSetting<Uint8Array>(MCP_CALL_LOG_NAME);
    const stored = sealed ? JSON.parse(textDecoder.decode(await open(masterKey, sealed, MCP_CALL_LOG_BINDING))) as McpCallRecord<Preview>[] : [];
    this.#isLoaded = true;
    this.#replace([...this.#records, ...stored]);
    if (this.#hasUnwritten) {
      await this.#write();
    }
  }

  async add(record: McpCallRecord<Preview>): Promise<void> {
    this.#replace([record, ...this.#records]);
    await this.#write();
  }

  async clear(): Promise<void> {
    this.#replace([]);
    await this.#write();
  }

  #replace(records: McpCallRecord<Preview>[]): void {
    this.#records = records.slice(0, MAX_MCP_CALL_RECORDS);
    this.#input.show(this.#records);
  }

  // 書いている間に足された記録は、書き終えてからまとめて 1 回で書く（全部を 1 つの暗号文にしているので、呼び出しごとに書くと重い）。
  async #write(): Promise<void> {
    this.#hasUnwritten = true;
    if (!this.#isLoaded || this.#isWriting) {
      return;
    }
    const { localStore, masterKey } = this.#input;
    this.#isWriting = true;
    try {
      while (this.#hasUnwritten) {
        this.#hasUnwritten = false;
        await localStore.writeSetting(MCP_CALL_LOG_NAME, await seal(masterKey, textEncoder.encode(JSON.stringify(this.#records)), MCP_CALL_LOG_BINDING));
      }
    } finally {
      this.#isWriting = false;
    }
  }
}
