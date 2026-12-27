import { describe, expect, it } from "vitest";
import { type McpToolCall, RetriedCalls } from "./retriedCalls";

const SECOND = 1_000;

// 時刻を手で進め、動いた回数を数える。動いている処理は finish で終える。
function newCalls() {
  let now = 0;
  const finishers: Array<() => void> = [];
  const retriedCalls = new RetriedCalls(() => now);
  const appendCall = (more: Partial<McpToolCall> = {}) => retriedCalls.run(
    { clientId: "a", toolName: "append_to_note", toolArguments: { noteId: "1", markdown: "追記" }, receivedAt: now, ...more },
    () => {
      const runCount = finishers.length + 1;
      return new Promise<string>((resolve) => { finishers.push(() => resolve(`${runCount} 回目`)); });
    },
  );
  return { appendCall, waitSeconds: (seconds: number) => { now += seconds * SECOND; }, finish: (index: number) => finishers[index]!(), runCount: () => finishers.length };
}

describe("RetriedCalls", () => {
  it("待つのをやめてやり直した呼び出しは、動いている途中の呼び出しと同じ結果になり、二度は動かない", async () => {
    const { appendCall, waitSeconds, finish, runCount } = newCalls();
    const first = appendCall();
    waitSeconds(60);
    const retried = appendCall();
    waitSeconds(5);
    finish(0);
    expect(await first).toEqual({ result: "1 回目", isRepeated: false });
    expect(await retried).toEqual({ result: "1 回目", isRepeated: true });
    expect(runCount()).toBe(1);
  });

  it("長く待たせた呼び出しが終わったあとのやり直しには、前の結果を 1 回だけ返し、その次は動かす", async () => {
    const { appendCall, waitSeconds, finish, runCount } = newCalls();
    const first = appendCall();
    waitSeconds(40);
    finish(0);
    await first;
    waitSeconds(20);
    expect(await appendCall({ toolArguments: { markdown: "追記", noteId: "1" } })).toEqual({ result: "1 回目", isRepeated: true });
    const again = appendCall();
    finish(1);
    expect(await again).toEqual({ result: "2 回目", isRepeated: false });
    expect(runCount()).toBe(2);
  });

  it("すぐに終わった呼び出しと同じ呼び出しは、もう一度動かす", async () => {
    const { appendCall, waitSeconds, finish } = newCalls();
    const first = appendCall();
    waitSeconds(1);
    finish(0);
    await first;
    const second = appendCall();
    finish(1);
    expect(await second).toEqual({ result: "2 回目", isRepeated: false });
  });

  it("続けて来た同じ呼び出しと、ほかのクライアントの同じ呼び出しは、どちらも動かす", async () => {
    const { appendCall, waitSeconds, runCount } = newCalls();
    void appendCall();
    waitSeconds(1);
    void appendCall();
    waitSeconds(60);
    void appendCall({ clientId: "b" });
    expect(runCount()).toBe(3);
  });

  it("長くかかって失敗した呼び出しのやり直しは、もう一度動かす", async () => {
    let now = 0;
    const retriedCalls = new RetriedCalls(() => now);
    const call = (work: () => Promise<string>) => retriedCalls.run({ clientId: "a", toolName: "create_note", toolArguments: {}, receivedAt: now }, work);
    await expect(call(async () => { now += 40 * SECOND; throw new Error("失敗"); })).rejects.toThrow("失敗");
    expect(await call(async () => "作った")).toEqual({ result: "作った", isRepeated: false });
  });
});
