// MCP のツールの呼び出しを動かす順番。読むツールは並べて動かし、変更するツールは 1 件ずつ順に動かす
// （読んでから書くまでの間に、別の変更を割り込ませない）。クライアントのやり直しは、二度動かさない（core/mcp/retriedCalls.ts）。

import { SerialQueue } from "../../core/local/serialQueue";
import { McpToolError, type RunMcpTool } from "../../core/mcp/mcpServer";
import { RetriedCalls } from "../../core/mcp/retriedCalls";
import { RESPONSE_TIMEOUT_MILLISECONDS } from "../platform/mcpGateway";

const REPEATED_CALL_NOTE = "This is the result of the same call made earlier, which took so long that you may not have received it. It was not run again. If you do want to run it once more, make the call again.";

// 呼び出しごとの、要求の出どころと、届いた時刻（1970 年からのミリ秒）。
export type McpCallOrigin = { clientId: string; receivedAt: number };

export function createMcpToolRunner(now: () => number = Date.now): (origin: McpCallOrigin) => RunMcpTool {
  const retriedCalls = new RetriedCalls(now);
  const changes = new SerialQueue();
  return ({ clientId, receivedAt }) => async (tool, toolArguments) => {
    const runInTime = () => {
      // 窓口がもう失敗を返した要求は、始めない（AI は、行われなかったものとして次へ進んでいる）。
      if (now() - receivedAt >= RESPONSE_TIMEOUT_MILLISECONDS) {
        throw new McpToolError("the call waited too long and was not run");
      }
      return tool.run(toolArguments);
    };
    if (tool.readOnly) {
      return { result: await runInTime() };
    }
    const { result, isRepeated } = await retriedCalls.run({ clientId, toolName: tool.name, toolArguments, receivedAt }, () => changes.run(async () => runInTime()));
    return { result, notes: isRepeated ? [REPEATED_CALL_NOTE] : [] };
  };
}
