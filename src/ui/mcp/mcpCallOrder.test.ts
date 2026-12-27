import { describe, expect, it } from "vitest";
import { RESPONSE_TIMEOUT_MILLISECONDS } from "../platform/mcpGateway";
import { createMcpCallOrder } from "./mcpCallOrder";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createMcpCallOrder", () => {
  it("変更は、別の要求の変更が終わってから行う", async () => {
    const orderOf = createMcpCallOrder(() => 0);
    const log: string[] = [];
    let finishFirst = () => {};
    const first = orderOf({ clientId: "a", receivedAt: 0 }).inOrder(async () => {
      log.push("1 件目を始めた");
      await new Promise<void>((resolve) => { finishFirst = resolve; });
      log.push("1 件目が終わった");
    });
    const second = orderOf({ clientId: "b", receivedAt: 0 }).inOrder(async () => { log.push("2 件目を始めた"); });
    await settle();
    expect(log).toEqual(["1 件目を始めた"]);
    finishFirst();
    await Promise.all([first, second]);
    expect(log).toEqual(["1 件目を始めた", "1 件目が終わった", "2 件目を始めた"]);
  });

  it("窓口が待つのをやめた要求の変更は、始めない", async () => {
    let isStarted = false;
    const { inOrder } = createMcpCallOrder(() => RESPONSE_TIMEOUT_MILLISECONDS)({ clientId: "a", receivedAt: 0 });
    await expect(inOrder(async () => { isStarted = true; })).rejects.toThrow("was not run");
    expect(isStarted).toBe(false);
  });
});
