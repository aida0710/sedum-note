// MCP の要求と応答の、HTTP と JSON-RPC の形。

import type { JsonObject } from "./mcpDefinition";

export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;

// ヘッダーの名前は小文字。
export type McpHttpRequest = { headers: Record<string, string>; body: string };
// body が空なら本文なし。
export type McpHttpResponse = { status: number; body: string };

// 本文を読み取った、応答の要る要求。
export type McpRequestMessage = { headers: Record<string, string>; id: unknown; method: string; params: JsonObject };

type JsonRpcError = { code: number; message: string; data?: JsonObject };

export const success = (id: unknown, result: JsonObject): McpHttpResponse => ({ status: 200, body: JSON.stringify({ jsonrpc: "2.0", id, result }) });

export function failure(status: number, id: unknown, { code, message, data }: JsonRpcError): McpHttpResponse {
  return { status, body: JSON.stringify({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } }) };
}
