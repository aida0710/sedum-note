// アプリ内の AI のチャットに渡す、メモのツール。中身は MCP と同じ共通のツール（noteTools/）で、チャットだけの決まりを足す。
//   - get_note は、1 回に MAX_NOTE_CHARACTERS 字までを返す。一部だけを返したときは本文の版（bodyRevision）が付かないので、
//     AI は、全体を読んでいない本文を差し替えられない。
// 完全な削除のツールも一覧に入れておく（許すかは設定の許可で決め、許していなければ呼ばれたときに断る）。一覧が会話の途中で
// 変わらないようにするため。

import type { NoteRepository } from "../../core/notes/noteRepository";
import { createNoteTools } from "../noteTools/createNoteTools";
import type { NoteTool } from "../noteTools/noteTool";

// get_note が 1 回に返す本文の長さ。ローカルの LLM の 32K トークン程度の文脈でも、ほかの会話と一緒に収まる大きさ。
export const MAX_NOTE_CHARACTERS = 30_000;

const readInParts = (tool: NoteTool): NoteTool => ({
  ...tool,
  prepare: async (toolArguments) => {
    const requested = toolArguments.maxCharacters ?? MAX_NOTE_CHARACTERS;
    return tool.prepare({ ...toolArguments, maxCharacters: typeof requested === "number" ? Math.min(requested, MAX_NOTE_CHARACTERS) : requested });
  },
});

export function createChatNoteTools(repository: NoteRepository): NoteTool[] {
  return createNoteTools(repository, { includesPermanentDelete: true, changedBy: "ai" }).map((tool) => (tool.name === "get_note" ? readInParts(tool) : tool));
}
