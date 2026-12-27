// MCP のツールの試験で使う、空のリポジトリとツールの呼び出し。

import "fake-indexeddb/auto";
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap";
import type * as Y from "yjs";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { newTestRepository } from "../../core/notes/repositoryFixtures";
import { documentSchema } from "../editor/documentSchema";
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
    return tool.run(toolArguments);
  };
  return { repository, run };
}

// Markdown では書けない形（文字色など）の本文を置く。
export function writeBlocks(body: Y.XmlFragment, blocks: Array<Record<string, unknown>>): void {
  prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: blocks }, body);
}
