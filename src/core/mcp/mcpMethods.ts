// MCP のメソッドの中身。結果は版によらない形で返し、版ごとの包み方は modernRequests.ts と legacyRequests.ts が決める。

import { type JsonObject, McpToolError, McpToolMedia, type McpPrompt, type McpResourceContents, type McpResourceProvider, type McpServerDefinition, type McpTool } from "./mcpDefinition";

// JSON-RPC と MCP が決めている失敗の番号。
export const INVALID_PARAMS = -32602;
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;
// 2025-11-25 までの版での、リソースが無いことを表す番号（最新の版では INVALID_PARAMS）。
const LEGACY_RESOURCE_NOT_FOUND = -32002;

type ProtocolFailureInput = {
  // 最新の版で返す HTTP の状態。以前の版では、どの失敗も 200 の応答の中に書く。
  status: number;
  code: number;
  // 以前の版だけ、番号が違うとき。
  legacyCode?: number;
  message: string;
  data?: JsonObject;
};

// 要求に、JSON-RPC の失敗で答えるときに投げる。
export class ProtocolFailure extends Error {
  constructor(readonly input: ProtocolFailureInput) {
    super(input.message);
    this.name = "ProtocolFailure";
  }
}

// 版ごとの包み方に渡す、サーバーの中身。
export type McpMethods = {
  name: string;
  version: string;
  // つなぎ始めるときに伝える、できることと使い方。
  describe: () => { capabilities: JsonObject; instructions: string };
  call: (method: string, params: JsonObject) => Promise<JsonObject>;
};

export function methodsOf(server: McpServerDefinition): McpMethods {
  return {
    name: server.name,
    version: server.version,
    describe: () => ({ capabilities: { tools: {}, resources: {}, prompts: {} }, instructions: server.instructions }),
    call: (method, params) => resultOf(method, params, server),
  };
}

const LOCKED_MESSAGE = "Sedum Note is locked, so its notes cannot be used now, and nothing was done. Ask the user to unlock Sedum Note, then try again.";

// ロックしている間の中身。ツールの呼び出しには、AI が読めるように「失敗した結果」で答える。ツールの一覧などは、空の一覧を返すと
// 解除したあとも覚えたままにするクライアントがあるので、失敗で答える。HTTP の状態は 200 にする（5xx にすると、公式のクライアントは
// 状態の番号だけを伝え、ロック中だという文を捨てる）。
export function lockedMethods({ name, version }: Pick<McpServerDefinition, "name" | "version">): McpMethods {
  const refuse = (): never => {
    throw new ProtocolFailure({ status: 200, code: INTERNAL_ERROR, message: LOCKED_MESSAGE });
  };
  return { name, version, describe: refuse, call: async (method) => (method === "tools/call" ? { content: [textContent(LOCKED_MESSAGE)], isError: true } : refuse()) };
}

async function resultOf(method: string, params: JsonObject, server: McpServerDefinition): Promise<JsonObject> {
  switch (method) {
    case "tools/list":
      return { tools: server.tools.map(describeTool) };
    case "tools/call":
      return callTool(server, params);
    case "resources/list": {
      const page = await server.resources.list(typeof params.cursor === "string" ? params.cursor : undefined);
      if (page === null) {
        throw invalidParams("Invalid cursor");
      }
      return page;
    }
    case "resources/templates/list":
      return { resourceTemplates: server.resources.templates };
    case "resources/read":
      return readResource(server.resources, String(params.uri));
    case "prompts/list":
      return { prompts: server.prompts.map(({ text: _, ...described }) => described) };
    case "prompts/get":
      return getPrompt(server.prompts, params);
    default:
      throw unknownMethod(method);
  }
}

// この版の HTTP では、知らないメソッドに 404 を返す。
export const unknownMethod = (method: string) => new ProtocolFailure({ status: 404, code: METHOD_NOT_FOUND, message: `Unknown method: ${method}` });
const invalidParams = (message: string) => new ProtocolFailure({ status: 400, code: INVALID_PARAMS, message });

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
    throw new ProtocolFailure({ status: 400, code: INTERNAL_ERROR, message: messageOf(error), data: { uri } });
  }
  if (contents === null) {
    throw new ProtocolFailure({ status: 400, code: INVALID_PARAMS, legacyCode: LEGACY_RESOURCE_NOT_FOUND, message: "Resource not found", data: { uri } });
  }
  return { contents: [contents] };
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

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
