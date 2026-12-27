// MCP のツールの試験で使う、空のリポジトリとツールの呼び出し。

import "fake-indexeddb/auto";
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap";
import { expect } from "vitest";
import type * as Y from "yjs";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { documentSchema } from "../editor/documentSchema";
import { problemsOf } from "../noteTools/argumentValidation";
import { createMcpNoteTools } from "./mcpNoteTools";

type RunTool = (name: string, toolArguments?: Record<string, unknown>) => Promise<any>;

export async function toolsOver(allowPermanentDelete = false): Promise<{ repository: NoteRepository; run: RunTool }> {
  const { repository } = await newTestRepository();
  const tools = createMcpNoteTools(repository, { allowPermanentDelete });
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
  return { repository, run };
}

// Markdown では書けない形（文字色など）の本文を置く。
export function writeBlocks(body: Y.XmlFragment, blocks: Array<Record<string, unknown>>): void {
  prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: blocks }, body);
}
