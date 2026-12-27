// MCP（Model Context Protocol）のサーバーの、最小の実装（ツール、リソース、プロンプト）。変化を知らせる機能（subscriptions）は無い。
//
// 対応するのは仕様 2026-07-28 の Streamable HTTP だけ（要求ごとに版を名乗る形。initialize で始める
// 以前の版には対応しない）。HTTP の待ち受けはアプリの Rust 側（src-tauri/src/mcp_gateway.rs）が行い、
// ここは「ヘッダーと本文を受け取って、状態と本文を返す」だけなので、HTTP なしで試験できる。
//
// 仕様: https://modelcontextprotocol.io/specification/2026-07-28

import { base64ToBytes } from "../crypto/base64";

export const MCP_PROTOCOL_VERSION = "2026-07-28";

const PROTOCOL_VERSION_META = "io.modelcontextprotocol/protocolVersion";
const CLIENT_CAPABILITIES_META = "io.modelcontextprotocol/clientCapabilities";
const SERVER_INFO_META = "io.modelcontextprotocol/serverInfo";

// JSON-RPC と MCP が決めている失敗の番号。
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_PROTOCOL_VERSION = -32022;

// サーバーの説明（対応する版と、ツールを持つこと）を使い回してよい時間（ミリ秒）。アプリの版ごとに決まっているので長くてよい。
const DISCOVERY_TTL_MILLISECONDS = 3_600_000;

// 一覧も中身も、設定（許可など）とメモの編集で変わるので、クライアントに使い回させない。
const NEVER_REUSED = { ttlMs: 0, cacheScope: "private" };

// Mcp-Name のヘッダーに同じ値を入れる決まりのメソッドと、その値の入っている params の項目。
const NAME_PARAMETERS: Record<string, string> = { "tools/call": "name", "resources/read": "uri", "prompts/get": "name" };

type JsonObject = Record<string, unknown>;

export type McpTool = {
  name: string;
  title: string;
  description: string;
  // 引数の JSON Schema（type は object）。
  inputSchema: JsonObject;
  // 結果の JSON Schema。画像を返すことのあるツールは持たない（結果の形が 1 つに決まらない）。
  outputSchema?: JsonObject;
  // 読むだけのツールは true。クライアントが確認の出し方を決めるのに使う。
  readOnly: boolean;
  // 元に戻せない変更をするツールは true。
  destructive: boolean;
  // 結果は JSON のオブジェクトか、画像（McpToolMedia）。失敗は McpToolError を投げる。
  run: (toolArguments: JsonObject) => Promise<unknown>;
};

export type McpResource = { uri: string; name: string; title?: string; mimeType?: string; size?: number; annotations?: { lastModified?: string } };
export type McpResourceTemplate = { uriTemplate: string; name: string; title?: string; description?: string; mimeType?: string };
export type McpResourceContents = { uri: string; mimeType?: string } & ({ text: string } | { blob: string });

export type McpResourceProvider = {
  templates: McpResourceTemplate[];
  // cursor は、前のページで返した nextCursor。読めない cursor なら null を返す。
  list: (cursor: string | undefined) => Promise<{ resources: McpResource[]; nextCursor?: string } | null>;
  // その uri のものが無ければ null。
  read: (uri: string) => Promise<McpResourceContents | null>;
};

export type McpPrompt = {
  name: string;
  title: string;
  description: string;
  arguments: Array<{ name: string; title: string; description: string; required: boolean }>;
  // AI に渡す、利用者の発言の文。
  text: (promptArguments: Record<string, string>) => string;
};

// 呼び出し側に伝える失敗（引数が違う、対象が無い、など）。
export class McpToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpToolError";
  }
}

// 画像を見せる結果。description は、画像と一緒に返す説明（JSON にできる値）。
export class McpToolMedia {
  constructor(readonly description: unknown, readonly image: { mimeType: string; base64: string }) {}
}

export type McpServerDefinition = {
  name: string;
  version: string;
  // クライアント（AI）に渡す、このサーバーの使い方。
  instructions: string;
  tools: McpTool[];
  resources: McpResourceProvider;
  prompts: McpPrompt[];
  // ツールの呼び出しを、いつ・どう動かすか（順番待ち、やり直しの扱い）。
  runTool: RunMcpTool;
};

// notes は、結果とは別に、AI に読ませる一言。
type McpToolOutcome = { result: unknown; notes?: string[] };
export type RunMcpTool = (tool: McpTool, toolArguments: JsonObject) => Promise<McpToolOutcome>;

// ヘッダーの名前は小文字。
export type McpHttpRequest = { headers: Record<string, string>; body: string };
// body が空なら本文なし。
export type McpHttpResponse = { status: number; body: string };

export async function handleMcpRequest(request: McpHttpRequest, server: McpServerDefinition): Promise<McpHttpResponse> {
  let message: JsonObject;
  try {
    const parsed: unknown = JSON.parse(request.body);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return failure(400, null, INVALID_REQUEST, "the body must be a single JSON-RPC message");
    }
    message = parsed as JsonObject;
  } catch {
    return failure(400, null, PARSE_ERROR, "the body is not JSON");
  }
  const id = message.id ?? null;
  const method = message.method;
  if (typeof method !== "string") {
    return failure(400, id, INVALID_REQUEST, "the message has no method");
  }
  // 応答の要らない知らせ。この版の HTTP では決まった知らせは無いが、受け取って捨てる。
  if (id === null) {
    return { status: 202, body: "" };
  }
  const supported = { supported: [MCP_PROTOCOL_VERSION] };
  if (method === "initialize") {
    return failure(400, id, UNSUPPORTED_PROTOCOL_VERSION, "this server speaks only the protocol versions without the initialize handshake", {
      ...supported, requested: String((message.params as JsonObject | undefined)?.protocolVersion ?? ""),
    });
  }
  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const requestedVersion = meta[PROTOCOL_VERSION_META];
  if (typeof requestedVersion !== "string" || !isObject(meta[CLIENT_CAPABILITIES_META])) {
    return failure(400, id, INVALID_PARAMS, `params._meta must carry ${PROTOCOL_VERSION_META} and ${CLIENT_CAPABILITIES_META}`);
  }
  if (request.headers["mcp-protocol-version"] !== requestedVersion) {
    return failure(400, id, HEADER_MISMATCH, "the MCP-Protocol-Version header does not match the request");
  }
  if (requestedVersion !== MCP_PROTOCOL_VERSION) {
    return failure(400, id, UNSUPPORTED_PROTOCOL_VERSION, "Unsupported protocol version", { ...supported, requested: requestedVersion });
  }
  if (request.headers["mcp-method"] !== method) {
    return failure(400, id, HEADER_MISMATCH, "the Mcp-Method header does not match the request");
  }
  const namedBy = NAME_PARAMETERS[method];
  if (namedBy !== undefined && decodedHeaderValue(request.headers["mcp-name"]) !== params[namedBy]) {
    return failure(400, id, HEADER_MISMATCH, "the Mcp-Name header does not match the request");
  }
  try {
    const result = await resultOf(method, params, server);
    const serverInfo = { [SERVER_INFO_META]: { name: server.name, version: server.version } };
    return { status: 200, body: JSON.stringify({ jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: serverInfo } }) };
  } catch (error) {
    if (error instanceof ProtocolFailure) {
      return failure(error.status, id, error.code, error.message, error.data);
    }
    throw error;
  }
}

// 要求に、JSON-RPC の失敗で答えるときに投げる。
class ProtocolFailure extends Error {
  constructor(readonly status: number, readonly code: number, message: string, readonly data?: JsonObject) {
    super(message);
    this.name = "ProtocolFailure";
  }
}

const invalidParams = (message: string, data?: JsonObject) => new ProtocolFailure(400, INVALID_PARAMS, message, data);

async function resultOf(method: string, params: JsonObject, server: McpServerDefinition): Promise<JsonObject> {
  switch (method) {
    case "server/discover":
      return {
        supportedVersions: [MCP_PROTOCOL_VERSION],
        capabilities: { tools: {}, resources: {}, prompts: {} },
        instructions: server.instructions,
        ttlMs: DISCOVERY_TTL_MILLISECONDS,
        // 利用者ごとの中身は入っていないが、この窓口はトークンを持つ 1 人のものなので、共有させない。
        cacheScope: "private",
      };
    case "tools/list":
      return { tools: server.tools.map(describeTool), ...NEVER_REUSED };
    case "tools/call":
      return callTool(server, params);
    case "resources/list": {
      const page = await server.resources.list(typeof params.cursor === "string" ? params.cursor : undefined);
      if (page === null) {
        throw invalidParams("Invalid cursor");
      }
      return { ...page, ...NEVER_REUSED };
    }
    case "resources/templates/list":
      return { resourceTemplates: server.resources.templates, ...NEVER_REUSED };
    case "resources/read":
      return readResource(server.resources, String(params.uri));
    case "prompts/list":
      return { prompts: server.prompts.map(({ text: _, ...described }) => described), ...NEVER_REUSED };
    case "prompts/get":
      return getPrompt(server.prompts, params);
    default:
      throw new ProtocolFailure(404, METHOD_NOT_FOUND, `Unknown method: ${method}`);
  }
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

function describeTool(tool: McpTool): JsonObject {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    annotations: { readOnlyHint: tool.readOnly, destructiveHint: tool.destructive, openWorldHint: false },
  };
}

const messageOf = (error: unknown): string =>
  error instanceof McpToolError ? error.message : `the app failed: ${error instanceof Error ? error.message : String(error)}`;

// ツールの中の失敗は、プロトコルの失敗ではなく「失敗した結果」として返す（AI が読んで直せるように）。
async function callTool({ tools, runTool }: McpServerDefinition, params: JsonObject): Promise<JsonObject> {
  const tool = tools.find((candidate) => candidate.name === params.name);
  if (!tool) {
    throw invalidParams(`Unknown tool: ${String(params.name)}`);
  }
  try {
    const { result, notes = [] } = await runTool(tool, isObject(params.arguments) ? params.arguments : {});
    // 画像の結果には structuredContent を付けない。付けると、画像を捨てて structuredContent だけを AI に見せるクライアントがある。
    return { content: [...contentOf(result), ...notes.map(textContent)], ...(result instanceof McpToolMedia ? {} : { structuredContent: result }), isError: false };
  } catch (error) {
    return { content: [textContent(messageOf(error))], isError: true };
  }
}

async function readResource(resources: McpResourceProvider, uri: string): Promise<JsonObject> {
  let contents: McpResourceContents | null;
  try {
    contents = await resources.read(uri);
  } catch (error) {
    throw new ProtocolFailure(400, INTERNAL_ERROR, messageOf(error), { uri });
  }
  if (contents === null) {
    throw invalidParams("Resource not found", { uri });
  }
  return { contents: [contents], ...NEVER_REUSED };
}

function getPrompt(prompts: McpPrompt[], params: JsonObject): JsonObject {
  const prompt = prompts.find((candidate) => candidate.name === params.name);
  if (!prompt) {
    throw invalidParams(`Unknown prompt: ${String(params.name)}`);
  }
  const given = Object.fromEntries(Object.entries(isObject(params.arguments) ? params.arguments : {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const missing = prompt.arguments.filter(({ name, required }) => required && !given[name]?.trim()).map(({ name }) => name);
  if (missing.length > 0) {
    throw invalidParams(`Missing required arguments: ${missing.join(", ")}`);
  }
  return { description: prompt.description, messages: [{ role: "user", content: textContent(prompt.text(given)) }] };
}

const textContent = (text: string): JsonObject => ({ type: "text", text });

function contentOf(result: unknown): JsonObject[] {
  if (result instanceof McpToolMedia) {
    return [...contentOf(result.description), { type: "image", data: result.image.base64, mimeType: result.image.mimeType }];
  }
  return [textContent(JSON.stringify(result, null, 2))];
}

function failure(status: number, id: unknown, code: number, message: string, data?: JsonObject): McpHttpResponse {
  return { status, body: JSON.stringify({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } }) };
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
