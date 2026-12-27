import { describe, expect, it } from "vitest";
import { handleMcpRequest, MCP_PROTOCOL_VERSION, type McpServerDefinition, McpToolError, McpToolMedia } from "./mcpServer";

const MISSING_FILE_URI = "note://broken";

const server: McpServerDefinition = {
  name: "sedum-note",
  version: "0.2.0",
  instructions: "notes",
  tools: [
    {
      name: "echo", title: "Echo", description: "returns the text", readOnly: true, destructive: false,
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      outputSchema: { type: "object", properties: { echoed: { type: "string" } }, required: ["echoed"] },
      run: async (toolArguments) => {
        if (typeof toolArguments.text !== "string") {
          throw new McpToolError("text must be a string");
        }
        return { echoed: toolArguments.text };
      },
    },
    {
      name: "photo", title: "Photo", description: "returns an image", readOnly: true, destructive: false,
      inputSchema: { type: "object", properties: {} },
      run: async () => new McpToolMedia({ fileName: "a.png" }, { mimeType: "image/png", base64: "iVBORw==" }),
    },
  ],
  resources: {
    templates: [{ uriTemplate: "note://{id}", name: "note" }],
    list: async (cursor) => {
      if (cursor === undefined) {
        return { resources: [{ uri: "note://1", name: "1 件目" }], nextCursor: "1" };
      }
      return cursor === "1" ? { resources: [{ uri: "note://2", name: "2 件目" }] } : null;
    },
    read: async (uri) => {
      if (uri === MISSING_FILE_URI) {
        throw new McpToolError("not on this device yet");
      }
      return uri === "note://メモ" ? { uri, mimeType: "text/markdown", text: "本文" } : null;
    },
  },
  prompts: [{
    name: "summarize", title: "要約", description: "メモを要約する",
    arguments: [{ name: "note", title: "メモ", description: "メモの題", required: true }],
    text: ({ note }) => `「${note}」を要約して`,
  }],
  runTool: async (tool, toolArguments) => ({ result: await tool.run(toolArguments), notes: toolArguments.text === "again" ? ["repeated"] : [] }),
};

const META = {
  "io.modelcontextprotocol/protocolVersion": MCP_PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

async function call(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const response = await handleMcpRequest({
    headers: { "mcp-protocol-version": MCP_PROTOCOL_VERSION, "mcp-method": method, ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 7, method, params: { _meta: META, ...params } }),
  }, server);
  return { status: response.status, message: response.body === "" ? null : JSON.parse(response.body) };
}

describe("handleMcpRequest", () => {
  it("server/discover で、対応する版と、ツール・リソース・プロンプトを持つことを答える", async () => {
    const { status, message } = await call("server/discover");
    expect(status).toBe(200);
    expect(message.id).toBe(7);
    expect(message.result).toMatchObject({
      resultType: "complete", supportedVersions: [MCP_PROTOCOL_VERSION], capabilities: { tools: {}, resources: {}, prompts: {} }, instructions: "notes",
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "sedum-note", version: "0.2.0" } },
    });
  });

  it("tools/list で、ツールの名前・説明・引数と結果の形・読むだけかどうかを返す", async () => {
    const { message } = await call("tools/list");
    expect(message.result.tools[0]).toEqual({
      name: "echo", title: "Echo", description: "returns the text",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      outputSchema: { type: "object", properties: { echoed: { type: "string" } }, required: ["echoed"] },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    });
  });

  it("tools/call で、ツールの結果を、文字と structuredContent の両方で返す", async () => {
    const { status, message } = await call("tools/call", { name: "echo", arguments: { text: "こんにちは" } }, { "mcp-name": "echo" });
    expect(status).toBe(200);
    expect(message.result.isError).toBe(false);
    expect(JSON.parse(message.result.content[0].text)).toEqual({ echoed: "こんにちは" });
    expect(message.result.structuredContent).toEqual({ echoed: "こんにちは" });
  });

  it("ツールの結果に添える一言は、結果の文字のあとに続ける", async () => {
    const { message } = await call("tools/call", { name: "echo", arguments: { text: "again" } }, { "mcp-name": "echo" });
    expect(message.result.content[1]).toEqual({ type: "text", text: "repeated" });
    expect(message.result.structuredContent).toEqual({ echoed: "again" });
  });

  it("tools/call で、画像の結果を、説明の文字と画像で返す", async () => {
    const { message } = await call("tools/call", { name: "photo" }, { "mcp-name": "photo" });
    expect(JSON.parse(message.result.content[0].text)).toEqual({ fileName: "a.png" });
    expect(message.result.content[1]).toEqual({ type: "image", data: "iVBORw==", mimeType: "image/png" });
  });

  it("ツールの中の失敗は、失敗した結果として返す", async () => {
    const { status, message } = await call("tools/call", { name: "echo", arguments: {} }, { "mcp-name": "echo" });
    expect(status).toBe(200);
    expect(message.result).toMatchObject({ isError: true, content: [{ type: "text", text: "text must be a string" }] });
  });

  it("知らないツールと知らないメソッドを断る", async () => {
    expect(await call("tools/call", { name: "nope" }, { "mcp-name": "nope" })).toMatchObject({ status: 400, message: { error: { code: -32602 } } });
    expect(await call("tasks/list")).toMatchObject({ status: 404, message: { error: { code: -32601 } } });
  });

  it("resources/list は、続きを nextCursor で返し、読めない cursor は断る", async () => {
    const first = await call("resources/list");
    expect(first.message.result).toMatchObject({ resources: [{ uri: "note://1" }], nextCursor: "1", ttlMs: 0, cacheScope: "private" });
    expect((await call("resources/list", { cursor: "1" })).message.result.resources).toEqual([{ uri: "note://2", name: "2 件目" }]);
    expect(await call("resources/list", { cursor: "?" })).toMatchObject({ status: 400, message: { error: { code: -32602 } } });
    expect((await call("resources/templates/list")).message.result.resourceTemplates).toEqual([{ uriTemplate: "note://{id}", name: "note" }]);
  });

  it("resources/read は中身を返す。ASCII で書けない uri は、base64 のヘッダーと照らす", async () => {
    const uri = "note://メモ";
    const header = `=?base64?${Buffer.from(uri).toString("base64")}?=`;
    expect((await call("resources/read", { uri }, { "mcp-name": header })).message.result.contents).toEqual([{ uri, mimeType: "text/markdown", text: "本文" }]);
    expect(await call("resources/read", { uri }, { "mcp-name": "=?base64?!?=" })).toMatchObject({ status: 400, message: { error: { code: -32020 } } });
  });

  it("resources/read は、無いリソースと、読めなかったリソースを、別の失敗で返す", async () => {
    const missing = "note://none";
    expect((await call("resources/read", { uri: missing }, { "mcp-name": missing })).message.error).toMatchObject({ code: -32602, data: { uri: missing } });
    expect((await call("resources/read", { uri: MISSING_FILE_URI }, { "mcp-name": MISSING_FILE_URI })).message.error).toMatchObject({ code: -32603, message: "not on this device yet" });
  });

  it("prompts/list で引数を、prompts/get で利用者の発言の文を返す。要る引数が無ければ断る", async () => {
    expect((await call("prompts/list")).message.result.prompts).toEqual([{
      name: "summarize", title: "要約", description: "メモを要約する", arguments: [{ name: "note", title: "メモ", description: "メモの題", required: true }],
    }]);
    const { message } = await call("prompts/get", { name: "summarize", arguments: { note: "議事録" } }, { "mcp-name": "summarize" });
    expect(message.result.messages).toEqual([{ role: "user", content: { type: "text", text: "「議事録」を要約して" } }]);
    expect(await call("prompts/get", { name: "summarize", arguments: {} }, { "mcp-name": "summarize" })).toMatchObject({ status: 400, message: { error: { code: -32602 } } });
    expect(await call("prompts/get", { name: "nope" }, { "mcp-name": "nope" })).toMatchObject({ status: 400, message: { error: { code: -32602 } } });
  });

  it("ヘッダーと本文が食い違う要求を断る", async () => {
    expect(await call("tools/list", {}, { "mcp-method": "tools/call" })).toMatchObject({ status: 400, message: { error: { code: -32020 } } });
    expect(await call("tools/list", {}, { "mcp-protocol-version": "2025-11-25" })).toMatchObject({ status: 400, message: { error: { code: -32020 } } });
    expect(await call("tools/call", { name: "echo", arguments: { text: "a" } }, { "mcp-name": "other" })).toMatchObject({ status: 400, message: { error: { code: -32020 } } });
  });

  it("対応していない版と、initialize で始める以前の版のクライアントには、対応する版を伝えて断る", async () => {
    const olderMeta = { ...META, "io.modelcontextprotocol/protocolVersion": "2025-11-25" };
    const older = await call("tools/list", { _meta: olderMeta }, { "mcp-protocol-version": "2025-11-25" });
    expect(older).toMatchObject({ status: 400, message: { error: { code: -32022, data: { supported: [MCP_PROTOCOL_VERSION], requested: "2025-11-25" } } } });
    const legacy = await handleMcpRequest({
      headers: {}, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
    }, server);
    expect(JSON.parse(legacy.body).error).toMatchObject({ code: -32022, data: { supported: [MCP_PROTOCOL_VERSION] } });
  });

  it("JSON でない本文と、版を名乗らない要求を断る。応答の要らない知らせは受け取るだけ", async () => {
    expect((await handleMcpRequest({ headers: {}, body: "not json" }, server)).status).toBe(400);
    const withoutMeta = await handleMcpRequest({
      headers: { "mcp-method": "tools/list" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }, server);
    expect(JSON.parse(withoutMeta.body).error.code).toBe(-32602);
    const notification = await handleMcpRequest({ headers: {}, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/whatever" }) }, server);
    expect(notification).toEqual({ status: 202, body: "" });
  });
});
