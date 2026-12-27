import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { newRandomId } from "../crypto/randomId";
import { importAesKey } from "../crypto/sealedBox";
import { IndexedDbLocalStore } from "../local/indexedDbLocalStore";
import { MAX_MCP_CALL_RECORDS, McpCallLog, type McpCallRecord } from "./mcpCallLog";

type TestPreview = { title: string };

const recordOf = (title: string): McpCallRecord<TestPreview> => ({
  id: newRandomId(), calledAt: "2026-12-27T00:00:00.000Z", clientName: "普段用", toolName: "get_note", preview: { title }, outcome: "done",
});

async function emptyLog() {
  const localStore = new IndexedDbLocalStore(`test-${newRandomId()}`);
  const masterKey = await importAesKey(crypto.getRandomValues(new Uint8Array(32)), false);
  const openLog = () => {
    const shown: { titles: string[] } = { titles: [] };
    const log = new McpCallLog<TestPreview>({ localStore, masterKey, show: (records) => { shown.titles = records.map(({ preview }) => preview?.title ?? ""); } });
    return { log, shown };
  };
  return openLog;
}

describe("McpCallLog", () => {
  it("新しい順に並べ、開き直しても残る", async () => {
    const openLog = await emptyLog();
    const { log, shown } = openLog();
    await log.load();
    await log.add(recordOf("1 件目"));
    await log.add(recordOf("2 件目"));
    expect(shown.titles).toEqual(["2 件目", "1 件目"]);
    const reopened = openLog();
    await reopened.log.load();
    expect(reopened.shown.titles).toEqual(["2 件目", "1 件目"]);
  });

  it("読み込みが済む前に足した記録は、前の記録と一緒に残る", async () => {
    const openLog = await emptyLog();
    const first = openLog();
    await first.log.load();
    await first.log.add(recordOf("前の記録"));
    const { log } = openLog();
    const adding = log.add(recordOf("読み込む前の記録"));
    await Promise.all([log.load(), adding]);
    const reopened = openLog();
    await reopened.log.load();
    expect(reopened.shown.titles).toEqual(["読み込む前の記録", "前の記録"]);
  });

  it("続けて足した記録も、最後まで書き残す", async () => {
    const openLog = await emptyLog();
    const { log } = openLog();
    await log.load();
    await Promise.all(["1", "2", "3"].map((title) => log.add(recordOf(title))));
    const reopened = openLog();
    await reopened.log.load();
    expect(reopened.shown.titles).toEqual(["3", "2", "1"]);
  });

  it("上限を超えると、古いものから消える。すべて消すと空になる", async () => {
    const openLog = await emptyLog();
    const { log, shown } = openLog();
    await log.load();
    await Promise.all(Array.from({ length: MAX_MCP_CALL_RECORDS + 1 }, (_, index) => log.add(recordOf(String(index)))));
    expect(shown.titles).toHaveLength(MAX_MCP_CALL_RECORDS);
    expect(shown.titles.at(-1)).toBe("1");
    await log.clear();
    const reopened = openLog();
    await reopened.log.load();
    expect(reopened.shown.titles).toEqual([]);
  });
});
