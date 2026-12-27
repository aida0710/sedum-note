import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { newRandomId } from "../crypto/randomId";
import { importAesKey, seal } from "../crypto/sealedBox";
import { IndexedDbLocalStore } from "../local/indexedDbLocalStore";
import { isMcpClientExpired, newMcpClient, readMcpSettings, writeMcpSettings } from "./mcpSettings";

async function emptyStore() {
  const masterKey = await importAesKey(crypto.getRandomValues(new Uint8Array(32)), false);
  return { localStore: new IndexedDbLocalStore(`test-${newRandomId()}`), masterKey };
}

describe("MCP の設定", () => {
  it("まだ設定していなければ、無効で、クライアントを 1 つ持つ", async () => {
    const { localStore, masterKey } = await emptyStore();
    const settings = await readMcpSettings(localStore, masterKey, "AI クライアント");
    expect(settings.enabled).toBe(false);
    expect(settings.clients.map(({ name }) => name)).toEqual(["AI クライアント"]);
  });

  it("保存したクライアントごとの設定を、そのまま読み戻す", async () => {
    const { localStore, masterKey } = await emptyStore();
    const limited = { ...newMcpClient("下書き用"), readOnly: true, notebookIds: ["a".repeat(32)], disabledTools: ["list_tags"], includesExcerpts: false };
    const settings = { enabled: true, port: 50_000, clients: [newMcpClient("普段用"), limited] };
    await writeMcpSettings(localStore, masterKey, settings);
    expect(await readMcpSettings(localStore, masterKey, "使わない名前")).toEqual(settings);
  });

  it("クライアントごとに分かれていない前の形の設定は、まだ設定していないものとして扱う", async () => {
    const { localStore, masterKey } = await emptyStore();
    const previousFormat = new TextEncoder().encode(JSON.stringify({ enabled: true, token: "t".repeat(64), allowPermanentDelete: true }));
    await localStore.writeSetting("sealedMcpSettings", await seal(masterKey, previousFormat, "settings:mcp"));
    const { enabled, clients } = await readMcpSettings(localStore, masterKey, "AI クライアント");
    expect(enabled).toBe(false);
    expect(clients).toHaveLength(1);
  });

  it("有効期限の時刻になると、期限切れになる", () => {
    const client = { ...newMcpClient("期限付き"), expiresAt: "2026-12-31T00:00:00.000Z" };
    expect(isMcpClientExpired(client, new Date("2026-12-30T23:59:59.999Z"))).toBe(false);
    expect(isMcpClientExpired(client, new Date("2026-12-31T00:00:00.000Z"))).toBe(true);
  });
});
