// MCP の仕様 2026-07-28 の要求に答える。要求ごとに版を名乗り、始めの手続き（initialize）は無い。

import { base64ToBytes } from "../crypto/base64";
import { failure, type McpHttpResponse, type McpRequestMessage, success } from "./jsonRpc";
import { INVALID_PARAMS, isObject, type McpMethods, ProtocolFailure } from "./mcpMethods";
import { MCP_PROTOCOL_VERSION, PROTOCOL_VERSION_META, SUPPORTED_PROTOCOL_VERSIONS } from "./protocolVersions";

const CLIENT_CAPABILITIES_META = "io.modelcontextprotocol/clientCapabilities";
const SERVER_INFO_META = "io.modelcontextprotocol/serverInfo";

const HEADER_MISMATCH = -32020;
const UNSUPPORTED_PROTOCOL_VERSION = -32022;

// クライアントが結果を使い回してよいかを書く決まりのメソッド。
const REUSABLE_METHODS = ["server/discover", "tools/list", "resources/list", "resources/templates/list", "resources/read", "prompts/list"];
// サーバーの説明も、一覧も中身も、設定（許可など）とメモの編集で変わるので、クライアントに使い回させない。
const NEVER_REUSED = { ttlMs: 0, cacheScope: "private" };

// Mcp-Name のヘッダーに同じ値を入れる決まりのメソッドと、その値の入っている params の項目。
const NAME_PARAMETERS: Record<string, string> = { "tools/call": "name", "resources/read": "uri", "prompts/get": "name" };

export async function answerModernRequest(request: McpRequestMessage, methods: McpMethods): Promise<McpHttpResponse> {
  const { id, method, params } = request;
  const refused = refusalOfHeaders(request);
  if (refused) {
    return refused;
  }
  try {
    const result = method === "server/discover" ? { supportedVersions: SUPPORTED_PROTOCOL_VERSIONS, ...methods.describe() } : await methods.call(method, params);
    const serverInfo = { [SERVER_INFO_META]: { name: methods.name, version: methods.version } };
    return success(id, { resultType: "complete", ...result, ...(REUSABLE_METHODS.includes(method) ? NEVER_REUSED : {}), _meta: serverInfo });
  } catch (error) {
    if (error instanceof ProtocolFailure) {
      return failure(error.input.status, id, error.input);
    }
    throw error;
  }
}

// 版と、ヘッダーと本文の食い違いを確かめる。よければ null。
function refusalOfHeaders({ headers, id, method, params }: McpRequestMessage): McpHttpResponse | null {
  const meta = isObject(params._meta) ? params._meta : {};
  const requestedVersion = meta[PROTOCOL_VERSION_META];
  if (typeof requestedVersion !== "string" || !isObject(meta[CLIENT_CAPABILITIES_META])) {
    return failure(400, id, { code: INVALID_PARAMS, message: `params._meta must carry ${PROTOCOL_VERSION_META} and ${CLIENT_CAPABILITIES_META}` });
  }
  if (headers["mcp-protocol-version"] !== requestedVersion) {
    return failure(400, id, { code: HEADER_MISMATCH, message: "the MCP-Protocol-Version header does not match the request" });
  }
  if (requestedVersion !== MCP_PROTOCOL_VERSION) {
    return failure(400, id, { code: UNSUPPORTED_PROTOCOL_VERSION, message: "Unsupported protocol version", data: { supported: SUPPORTED_PROTOCOL_VERSIONS, requested: requestedVersion } });
  }
  if (headers["mcp-method"] !== method) {
    return failure(400, id, { code: HEADER_MISMATCH, message: "the Mcp-Method header does not match the request" });
  }
  const namedBy = NAME_PARAMETERS[method];
  if (namedBy !== undefined && decodedHeaderValue(headers["mcp-name"]) !== params[namedBy]) {
    return failure(400, id, { code: HEADER_MISMATCH, message: "the Mcp-Name header does not match the request" });
  }
  return null;
}

// 名前が ASCII で書けないとき、クライアントは =?base64?…?= の形にしてヘッダーに入れる（仕様の Value Encoding）。
function decodedHeaderValue(value: string | undefined): string | undefined {
  const encoded = /^=\?base64\?(.*)\?=$/.exec(value ?? "")?.[1];
  if (encoded === undefined) {
    return value;
  }
  try {
    return new TextDecoder().decode(base64ToBytes(encoded));
  } catch {
    return undefined;
  }
}
