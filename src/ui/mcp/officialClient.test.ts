import "fake-indexeddb/auto";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import type { McpServerDefinition } from "../../core/mcp/mcpDefinition";
import { handleMcpRequest, handleMcpRequestWhileLocked } from "../../core/mcp/mcpServer";
import { MCP_PROTOCOL_VERSION } from "../../core/mcp/protocolVersions";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { createMcpNotePrompts } from "./mcpNotePrompts";
import { createMcpNoteResources } from "./mcpNoteResources";
import { createMcpCallOrder } from "./mcpCallOrder";
import { createMcpNoteTools, serverInstructionsFor } from "./mcpNoteTools";
import { testClient } from "./mcpToolFixtures";

// MCP の公式のクライアントを、HTTP を通さずにこのアプリのサーバーの処理へつなぐ。
// 仕様の読み違いは、自分で書いた要求では見つからない（サーバーと同じ読み違いをするため）。
async function connectOfficialClient(mode: "auto" | "legacy", { startsLocked = false } = {}) {
  const { repository } = await newTestRepository();
  const settings = testClient();
  const { runTool, inOrder } = createMcpCallOrder()({ clientId: settings.id, receivedAt: Date.now() });
  const reportCall = () => {};
  const server: McpServerDefinition = {
    name: "sedum-note", version: "test", instructions: serverInstructionsFor(settings),
    tools: createMcpNoteTools(repository, { client: settings, inOrder, reportCall, requestApproval: async () => "rejected", saveBackup: async () => ({ isSaved: false, noteCount: 0, missingAttachmentCount: 0 }) }),
    resources: createMcpNoteResources({ repository, client: settings, reportCall }), prompts: createMcpNotePrompts(), runTool,
  };
  let isLocked = startsLocked;
  const lock = () => { isLocked = true; };
  const serveInProcess: typeof fetch = async (_url, init) => {
    // 以前の版のクライアントは、サーバーからの知らせを受ける接続（GET）も試す。窓口は POST のほかを断る。
    if (init?.method !== "POST") {
      return new Response(null, { status: 405 });
    }
    const headers = Object.fromEntries([...new Headers(init?.headers).entries()].map(([name, value]) => [name.toLowerCase(), value]));
    const request = { headers, body: String(init.body ?? "") };
    const response = await (isLocked ? handleMcpRequestWhileLocked(request, server) : handleMcpRequest(request, server));
    return new Response(response.body === "" ? null : response.body, { status: response.status, headers: { "Content-Type": "application/json" } });
  };
  const client = new Client({ name: "official-client", version: "1.0.0" }, { versionNegotiation: { mode } });
  const connected = client.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1:47821/mcp"), { fetch: serveInProcess }));
  return { client, connected, repository, lock };
}

// 公式のクライアントは、結果をツールの outputSchema に照らし、合わなければ投げる。
const resultOf = (toolResult: { structuredContent?: unknown }): any => toolResult.structuredContent;

describe("MCP の公式のクライアント", () => {
  it("最新の手順（server/discover）でつながり、ツールの一覧・作成・読み取り・失敗の結果が通る", async () => {
    const { client, connected, repository } = await connectOfficialClient("auto");
    await connected;
    expect(client.getNegotiatedProtocolVersion()).toBe(MCP_PROTOCOL_VERSION);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain("replace_note_body");
    expect(tools.find((tool) => tool.name === "search_notes")?.annotations?.readOnlyHint).toBe(true);
    // 結果の形を名乗らないのは、画像を返すことのあるツールだけ。
    expect(tools.filter((tool) => tool.outputSchema === undefined).map((tool) => tool.name)).toEqual(["read_attachment"]);

    const created = resultOf(await client.callTool({ name: "create_note", arguments: { title: "公式のクライアントから", markdown: "## 見出し\n\n本文" } }));
    expect(repository.note(created.noteId)?.content.title).toBe("公式のクライアントから");
    expect(resultOf(await client.callTool({ name: "get_note", arguments: { noteId: created.noteId } })).markdown).toContain("## 見出し");

    const missing = await client.callTool({ name: "get_note", arguments: { noteId: "0".repeat(32) } });
    expect(missing.isError).toBe(true);
    await client.close();
  });

  it("メモと添付を、リソースとして読める。ゴミ箱のメモは並ばず、読めない", async () => {
    const { client, connected, repository } = await connectOfficialClient("auto");
    await connected;
    const { noteId } = resultOf(await client.callTool({ name: "create_note", arguments: { title: "議事録", markdown: "決まったこと" } }));
    const trashed = await repository.createNote({ title: "捨てたメモ" });
    await repository.moveNoteToTrash(trashed.id);

    const { resources } = await client.listResources();
    expect(resources.map(({ uri, name, mimeType }) => ({ uri, name, mimeType }))).toEqual([{ uri: `sedum-note://note/${noteId}`, name: "議事録", mimeType: "text/markdown" }]);
    const [contents] = (await client.readResource({ uri: resources[0]!.uri })).contents;
    expect(contents).toMatchObject({ mimeType: "text/markdown", text: "# 議事録\n\n決まったこと" });
    expect((await client.listResourceTemplates()).resourceTemplates.map(({ name }) => name)).toEqual(["note", "attachment"]);
    const { attachmentId } = resultOf(await client.callTool({ name: "add_attachment", arguments: { noteId, fileName: "表.csv", text: "a,b" } }));
    expect((await client.readResource({ uri: `sedum-note://attachment/${attachmentId}` })).contents[0]).toMatchObject({ mimeType: "text/csv", blob: "YSxi" });
    await expect(client.readResource({ uri: `sedum-note://note/${trashed.id}` })).rejects.toThrow("Resource not found");
    await client.close();
  });

  it("リソースの一覧は、件数が多ければ続きを読める", async () => {
    const { client, connected, repository } = await connectOfficialClient("auto");
    await connected;
    for (let index = 0; index < 101; index += 1) {
      await repository.createNote();
    }
    // 公式のクライアントは、cursor を渡さなければ、続きを最後まで読んで 1 つにまとめる。
    const { resources } = await client.listResources();
    expect(new Set(resources.map(({ uri }) => uri)).size).toBe(101);
    await client.close();
  });

  it("定型の頼み方をプロンプトとして選べる", async () => {
    const { client, connected } = await connectOfficialClient("auto");
    await connected;
    expect((await client.listPrompts()).prompts.map(({ name }) => name)).toEqual(["summarize_note", "answer_from_notes", "organize_notes"]);
    const { messages } = await client.getPrompt({ name: "summarize_note", arguments: { note: "議事録" } });
    expect(messages[0]).toMatchObject({ role: "user", content: { type: "text", text: expect.stringContaining("議事録") } });
    await client.close();
  });

  it("以前の手順（initialize）のクライアントも、ツール・リソース・プロンプトを使える", async () => {
    const { client, connected, repository } = await connectOfficialClient("legacy");
    await connected;
    expect(client.getNegotiatedProtocolVersion()).toBe("2025-11-25");
    expect((await client.listTools()).tools.map(({ name }) => name)).toContain("replace_note_body");
    const { noteId } = resultOf(await client.callTool({ name: "create_note", arguments: { title: "議事録", markdown: "決まったこと" } }));
    expect(repository.note(noteId)?.content.title).toBe("議事録");
    expect((await client.listResources()).resources.map(({ name }) => name)).toEqual(["議事録"]);
    await expect(client.readResource({ uri: "sedum-note://note/none" })).rejects.toThrow("Resource not found");
    expect((await client.listPrompts()).prompts).toHaveLength(3);
    await client.close();
  });

  it("つないだあとでロックすると、呼び出しの結果でロック中だと分かる", async () => {
    for (const mode of ["auto", "legacy"] as const) {
      const { client, connected, lock } = await connectOfficialClient(mode);
      await connected;
      lock();
      const result = await client.callTool({ name: "search_notes", arguments: {} });
      expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringContaining("Ask the user to unlock Sedum Note") }] });
      await client.close();
    }
  });

  it("ロックしている間につなぎ始めると、失敗の理由でロック中だと分かる", async () => {
    for (const mode of ["auto", "legacy"] as const) {
      const { connected } = await connectOfficialClient(mode, { startsLocked: true });
      await expect(connected).rejects.toThrow("Ask the user to unlock Sedum Note");
    }
  });
});
