// MCP の窓口の設定（有効か、ポート、受け付けるクライアント）。クライアントのトークンを知っていればメモを読めるので、
// マスターキーで暗号化して手元に置く。ロックしている間は、手元にも平文のトークンが無い。
// このデバイスだけの設定で、同期もバックアップもしない。

import { newRandomId } from "../crypto/randomId";
import { open, seal } from "../crypto/sealedBox";
import type { LocalStore } from "../local/localStore";
import type { AiToolPermissions } from "./aiSettings";

const MCP_SETTINGS_BINDING = "settings:mcp";
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// 待ち受けるポートの既定。クライアントの設定に書くので、起動のたびに変わらないよう決めておく。
// ほかのよく使われるソフトと重ならない番号を選んだ。
const DEFAULT_MCP_PORT = 47821;
// 1023 より小さいポートは、OS がふつうのアプリに使わせない。
export const MCP_PORT_RANGE = { minimum: 1024, maximum: 65535 };

// 既定では、変更も聞かずに行う（確認を出す AI クライアントが多いので、二重に聞かない）。完全な削除はさせない。
const DEFAULT_MCP_PERMISSIONS: AiToolPermissions = { read: "allow", edit: "allow", trash: "allow", permanentDelete: "deny" };

// 受け付ける AI クライアント。トークンごとに、できることを決める。
export type McpClient = {
  id: string;
  // 利用者が付けた名前。
  name: string;
  // クライアントが Authorization: Bearer に入れる値。
  token: string;
  createdAt: string;
  // この時刻を過ぎたら受け付けない。null なら期限なし。
  expiresAt: string | null;
  // 読むだけにする（permissions の、変更の許可より優先する）。
  readOnly: boolean;
  permissions: AiToolPermissions;
  // 使わせないツールの名前（search_notes など）。
  disabledTools: string[];
  // 使えるノートブック（中のノートブックも含む）。null なら、すべてのメモ。
  notebookIds: string[] | null;
  // 検索などの一覧に、本文の抜き書きを入れるか。
  includesExcerpts: boolean;
};

export type McpSettings = {
  enabled: boolean;
  port: number;
  clients: McpClient[];
};

// 128 ビットの乱数を 2 つつなげた 256 ビット。
export function newMcpToken(): string {
  return newRandomId() + newRandomId();
}

export function newMcpClient(name: string): McpClient {
  return {
    id: newRandomId(), name, token: newMcpToken(), createdAt: new Date().toISOString(), expiresAt: null,
    readOnly: false, permissions: DEFAULT_MCP_PERMISSIONS, disabledTools: [], notebookIds: null, includesExcerpts: true,
  };
}

export const isMcpClientExpired = ({ expiresAt }: McpClient, now: Date): boolean => expiresAt !== null && new Date(expiresAt) <= now;

// まだ設定していなければ、無効で、クライアントを 1 つ持つ設定を返す（保存はしない）。firstClientName は、そのクライアントの名前。
export async function readMcpSettings(localStore: LocalStore, masterKey: CryptoKey, firstClientName: string): Promise<McpSettings> {
  const initialSettings: McpSettings = { enabled: false, port: DEFAULT_MCP_PORT, clients: [newMcpClient(firstClientName)] };
  const sealed = await localStore.readSetting<Uint8Array>("sealedMcpSettings");
  const stored = sealed ? JSON.parse(textDecoder.decode(await open(masterKey, sealed, MCP_SETTINGS_BINDING))) as Partial<McpSettings> : {};
  // クライアントの無い前の形の設定は、読まずに、まだ設定していないものとして扱う。
  return stored.clients ? stored as McpSettings : initialSettings;
}

export async function writeMcpSettings(localStore: LocalStore, masterKey: CryptoKey, settings: McpSettings): Promise<void> {
  await localStore.writeSetting("sealedMcpSettings", await seal(masterKey, textEncoder.encode(JSON.stringify(settings)), MCP_SETTINGS_BINDING));
}
