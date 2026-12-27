// initialize で始める、MCP の以前の版（2025-03-26〜2025-11-25）の要求に答える。
//
// つないだ相手ごとの状態は持たず、セッションの ID も配らない（仕様では、どちらもサーバーが決めてよい）。
// 仕様: https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle

import { failure, type McpHttpResponse, type McpRequestMessage, success } from "./jsonRpc";
import type { JsonObject } from "./mcpDefinition";
import { isObject, type McpMethods, ProtocolFailure } from "./mcpMethods";
import { LEGACY_PROTOCOL_VERSIONS, PROTOCOL_VERSION_META } from "./protocolVersions";

// 最新の版の要求は、params._meta で版を名乗る。以前の版は、ヘッダーで名乗る（2025-03-26 の版は、ヘッダーも付けない）。
export function isLegacyRequest({ headers, method, params }: McpRequestMessage): boolean {
  const version = headers["mcp-protocol-version"];
  const namesVersionInMeta = isObject(params._meta) && PROTOCOL_VERSION_META in params._meta;
  return method === "initialize" || (!namesVersionInMeta && (version === undefined || LEGACY_PROTOCOL_VERSIONS.includes(version)));
}

export async function answerLegacyRequest({ id, method, params }: McpRequestMessage, methods: McpMethods): Promise<McpHttpResponse> {
  try {
    return success(id, await legacyResultOf(method, params, methods));
  } catch (error) {
    if (error instanceof ProtocolFailure) {
      // 以前の版のクライアントは、200 でない応答の本文を読まない。404 は、セッションが切れた印と受け取る。
      return failure(200, id, { ...error.input, code: error.input.legacyCode ?? error.input.code });
    }
    throw error;
  }
}

async function legacyResultOf(method: string, params: JsonObject, methods: McpMethods): Promise<JsonObject> {
  switch (method) {
    case "initialize":
      return { protocolVersion: agreedVersion(params.protocolVersion), ...methods.describe(), serverInfo: { name: methods.name, version: methods.version } };
    case "ping":
      return {};
    default:
      return methods.call(method, params);
  }
}

// クライアントの求める版に対応していれば、その版。していなければ、対応している中で最も新しい版を返し、続けるかはクライアントが決める。
const agreedVersion = (requested: unknown): string => LEGACY_PROTOCOL_VERSIONS.find((version) => version === requested) ?? LEGACY_PROTOCOL_VERSIONS[0]!;
