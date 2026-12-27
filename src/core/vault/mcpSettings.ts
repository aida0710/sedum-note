// MCP の窓口の設定（有効か、ポート、トークン、完全な削除を許すか）。トークンを知っていればメモを読めるので、
// マスターキーで暗号化して手元に置く。ロックしている間は、手元にも平文のトークンが無い。
// このデバイスだけの設定で、同期もバックアップもしない。

import { newRandomId } from "../crypto/randomId";
import { open, seal } from "../crypto/sealedBox";
import type { LocalStore } from "../local/localStore";

const MCP_SETTINGS_BINDING = "settings:mcp";
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// 待ち受けるポートの既定。クライアントの設定に書くので、起動のたびに変わらないよう決めておく。
// ほかのよく使われるソフトと重ならない番号を選んだ。
export const DEFAULT_MCP_PORT = 47821;
// 1023 より小さいポートは、OS がふつうのアプリに使わせない。
export const MCP_PORT_RANGE = { minimum: 1024, maximum: 65535 };

export type McpSettings = {
  enabled: boolean;
  port: number;
  // MCP のクライアントが Authorization: Bearer に入れる値。
  token: string;
  // 完全な削除（元に戻せない）のツールを出すか。
  allowPermanentDelete: boolean;
};

// 128 ビットの乱数を 2 つつなげた 256 ビット。
export function newMcpToken(): string {
  return newRandomId() + newRandomId();
}

// まだ設定していなければ、無効で、新しいトークンを持つ設定を返す（保存はしない）。
export async function readMcpSettings(localStore: LocalStore, masterKey: CryptoKey): Promise<McpSettings> {
  const initialSettings: McpSettings = { enabled: false, port: DEFAULT_MCP_PORT, token: newMcpToken(), allowPermanentDelete: false };
  const sealed = await localStore.readSetting<Uint8Array>("sealedMcpSettings");
  // 前の版で保存した設定には、ポートが無い。
  return sealed ? { ...initialSettings, ...JSON.parse(textDecoder.decode(await open(masterKey, sealed, MCP_SETTINGS_BINDING))) as Partial<McpSettings> } : initialSettings;
}

export async function writeMcpSettings(localStore: LocalStore, masterKey: CryptoKey, settings: McpSettings): Promise<void> {
  await localStore.writeSetting("sealedMcpSettings", await seal(masterKey, textEncoder.encode(JSON.stringify(settings)), MCP_SETTINGS_BINDING));
}
