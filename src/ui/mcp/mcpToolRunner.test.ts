import { describe, expect, it } from "vitest";
import type { McpTool } from "../../core/mcp/mcpServer";
import { RESPONSE_TIMEOUT_MILLISECONDS } from "../platform/mcpGateway";
import { createMcpToolRunner } from "./mcpToolRunner";

// 呼ばれた順と、終える手順を記録するツール。
function recordingTool(name: string, readOnly: boolean, log: string[]) {
  const finishers: Array<() => void> = [];
  const tool: McpTool = {
    name, title: name, description: "", inputSchema: { type: "object" }, readOnly, destructive: false,
    run: async ({ step }) => {
      log.push(`${String(step)} を始めた`);
      await new Promise<void>((resolve) => { finishers.push(resolve); });
      return { step };
    },
  };
  return { tool, finish: (index: number) => finishers[index]!() };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createMcpToolRunner", () => {
  it("変更するツールは、前の呼び出しが終わってから動かす。読むツールは待たずに動かす", async () => {
    const log: string[] = [];
    const run = createMcpToolRunner(() => 0)({ clientId: "a", receivedAt: 0 });
    const [change, read] = [recordingTool("change", false, log), recordingTool("read", true, log)];
    const first = run(change.tool, { step: "変更 1" });
    void run(change.tool, { step: "変更 2" });
    void run(read.tool, { step: "読み取り" });
    await settle();
    expect(log).toEqual(["読み取り を始めた", "変更 1 を始めた"]);
    change.finish(0);
    await first;
    await settle();
    expect(log.at(-1)).toBe("変更 2 を始めた");
  });

  it("窓口が待つのをやめた呼び出しは、始めない", async () => {
    const log: string[] = [];
    const run = createMcpToolRunner(() => RESPONSE_TIMEOUT_MILLISECONDS)({ clientId: "a", receivedAt: 0 });
    await expect(run(recordingTool("change", false, log).tool, { step: "変更" })).rejects.toThrow("was not run");
    expect(log).toEqual([]);
  });
});
