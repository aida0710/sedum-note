// MCP のツールの試験で使う、空のリポジトリとツールの呼び出し。

import "fake-indexeddb/auto";
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap";
import { expect } from "vitest";
import type * as Y from "yjs";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { type McpClient, newMcpClient } from "../../core/vault/mcpSettings";
import { documentSchema } from "../editor/documentSchema";
import { problemsOf } from "../noteTools/argumentValidation";
import { limitToNotebooks } from "../noteTools/notebookLimitedRepository";
import type { SavedBackup } from "../shared/saveBackupFile";
import { createMcpNoteTools, type McpApprovalAnswer, type McpApprovalQuestion, type McpCallReport } from "./mcpNoteTools";

export type RunTool = (name: string, toolArguments?: Record<string, unknown>) => Promise<any>;

type ClientToolsInput = {
  repository: NoteRepository;
  // 足したばかりのクライアントの設定から変える所。
  settings?: Partial<McpClient>;
  answerApproval?: (question: McpApprovalQuestion) => Promise<McpApprovalAnswer>;
  reportCall?: (report: McpCallReport) => void;
  saveBackup?: () => Promise<SavedBackup>;
};

export const testClient = (settings: Partial<McpClient> = {}): McpClient => ({ ...newMcpClient("試験のクライアント"), ...settings });

// 同じリポジトリを、設定の違うクライアントから使う。
export function toolsOfClient({ repository, settings, answerApproval, reportCall = () => {}, saveBackup = async () => ({ isSaved: true, noteCount: 0, missingAttachmentCount: 0 }) }: ClientToolsInput): { toolNames: string[]; run: RunTool } {
  const client = testClient(settings);
  const tools = createMcpNoteTools(client.notebookIds === null ? repository : limitToNotebooks(repository, client.notebookIds), {
    client, reportCall, inOrder: (change) => change(),
    requestApproval: answerApproval ?? (async () => { throw new Error("確認を求めた"); }),
    saveBackup,
  });
  const run: RunTool = async (name, toolArguments = {}) => {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) {
      throw new Error(`no tool ${name}`);
    }
    const result = await tool.run(toolArguments);
    // クライアントが結果を確かめて断らないよう、ツールが名乗っている結果の形（outputSchema）に、いつも照らす。
    if (tool.outputSchema) {
      expect(problemsOf(result, tool.outputSchema, ""), `${name} の結果`).toEqual([]);
    }
    return result;
  };
  return { toolNames: tools.map(({ name }) => name), run };
}

export async function toolsOver(settings: Partial<McpClient> = {}): Promise<{ repository: NoteRepository; run: RunTool }> {
  const { repository } = await newTestRepository();
  return { repository, run: toolsOfClient({ repository, settings }).run };
}

// Markdown では書けない形（文字色など）の本文を置く。
export function writeBlocks(body: Y.XmlFragment, blocks: Array<Record<string, unknown>>): void {
  prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: blocks }, body);
}
