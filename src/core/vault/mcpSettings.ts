// MCP の窓口の設定（有効か、ポート、受け付けるクライアント）。このデバイスだけの設定で、同期もバックアップもしない。
//
// クライアントのトークンを知っていればメモを読めるので、クライアントの設定はマスターキーで暗号化して手元に置く。ロックしている間は、
// 手元にも平文のトークンが無い。有効かとポートは、ロック中も「ロック中」と答える窓口を開くのに使うので、暗号化しない。

import { newRandomId } from "../crypto/randomId";
import { open, seal } from "../crypto/sealedBox";
import type { LocalStore } from "../local/localStore";
import type { AiToolPermissions } from "./aiSettings";

const MCP_CLIENTS_BINDING = "settings:mcpClients";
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

export type McpEndpoint = { enabled: boolean; port: number };
export type McpSettings = McpEndpoint & { clients: McpClient[] };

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

// ロックしていても読める。まだ設定していなければ、無効。
export async function readMcpEndpoint(localStore: LocalStore): Promise<McpEndpoint> {
  return await localStore.readSetting<McpEndpoint>("mcpEndpoint") ?? { enabled: false, port: DEFAULT_MCP_PORT };
}

// まだ設定していなければ、クライアントを 1 つ持つ設定を返す（保存はしない）。firstClientName は、そのクライアントの名前。
export async function readMcpSettings(localStore: LocalStore, masterKey: CryptoKey, firstClientName: string): Promise<McpSettings> {
  const sealed = await localStore.readSetting<Uint8Array>("sealedMcpClients");
  const clients = sealed ? JSON.parse(textDecoder.decode(await open(masterKey, sealed, MCP_CLIENTS_BINDING))) as McpClient[] : [newMcpClient(firstClientName)];
  return { ...await readMcpEndpoint(localStore), clients };
}

export async function writeMcpSettings(localStore: LocalStore, masterKey: CryptoKey, { enabled, port, clients }: McpSettings): Promise<void> {
  await localStore.writeSetting("sealedMcpClients", await seal(masterKey, textEncoder.encode(JSON.stringify(clients)), MCP_CLIENTS_BINDING));
  await localStore.writeSetting("mcpEndpoint", { enabled, port });
}
