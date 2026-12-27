// MCP（Model Context Protocol）のサーバーの、最小の実装（ツール、リソース、プロンプト）。変化を知らせる機能（subscriptions）は無い。
//
// HTTP の待ち受けはアプリの Rust 側（src-tauri/src/mcp_gateway.rs）が行い、ここは「ヘッダーと本文を受け取って、状態と本文を返す」
// だけなので、HTTP なしで試験できる。最新の版（要求ごとに版を名乗る。modernRequests.ts）と、以前の版（initialize で始める。
// legacyRequests.ts）の両方に、同じ中身（mcpMethods.ts）で答える。どちらの版かは、要求ごとに見分け、つないだ相手は覚えない。
//
// 仕様: https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning

import { failure, INVALID_REQUEST, type McpHttpRequest, type McpHttpResponse, type McpRequestMessage, PARSE_ERROR } from "./jsonRpc";
import { answerLegacyRequest, isLegacyRequest } from "./legacyRequests";
import type { JsonObject, McpServerDefinition } from "./mcpDefinition";
import { isObject, lockedMethods, type McpMethods, methodsOf } from "./mcpMethods";
import { answerModernRequest } from "./modernRequests";

export const handleMcpRequest = (request: McpHttpRequest, server: McpServerDefinition): Promise<McpHttpResponse> => answer(request, methodsOf(server));

// ロックしている間の要求に答える。だれの要求かは確かめられない（トークンも暗号化してある）ので、ロックしていることだけを伝える。
export const handleMcpRequestWhileLocked = (request: McpHttpRequest, server: Pick<McpServerDefinition, "name" | "version">): Promise<McpHttpResponse> =>
  answer(request, lockedMethods(server));

async function answer({ headers, body }: McpHttpRequest, methods: McpMethods): Promise<McpHttpResponse> {
  let message: JsonObject;
  try {
    const parsed: unknown = JSON.parse(body);
    // 何件かをまとめて送る形（2025-03-26 の版だけにあった）は受け付けない。
    if (!isObject(parsed)) {
      return failure(400, null, { code: INVALID_REQUEST, message: "the body must be a single JSON-RPC message" });
    }
    message = parsed;
  } catch {
    return failure(400, null, { code: PARSE_ERROR, message: "the body is not JSON" });
  }
  const { id = null, method } = message;
  if (typeof method !== "string") {
    return failure(400, id, { code: INVALID_REQUEST, message: "the message has no method" });
  }
  // 応答の要らない知らせ（以前の版の notifications/initialized など）は、受け取って捨てる。
  if (id === null) {
    return { status: 202, body: "" };
  }
  const request: McpRequestMessage = { headers, id, method, params: isObject(message.params) ? message.params : {} };
  return isLegacyRequest(request) ? answerLegacyRequest(request, methods) : answerModernRequest(request, methods);
}
