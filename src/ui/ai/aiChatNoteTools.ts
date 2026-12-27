// アプリ内の AI のチャットに渡す、メモのツール。中身は MCP と同じ共通のツール（noteTools/）で、チャットだけの決まりを足す。
//   - 長い文を返すツールは、1 回に MAX_NOTE_CHARACTERS 字までを返す。get_note は、一部だけを返したときは本文の版（bodyRevision）を
//     付けないので、AI は、全体を読んでいない本文を差し替えられない。
//   - 添付は、文字にできるものだけを渡す（つなぎ先のサーバーには、ツールの結果に文字しか受け付けないものがある）。
// 完全な削除のツールも一覧に入れておく（許すかは設定の許可で決め、許していなければ呼ばれたときに断る）。一覧が会話の途中で
// 変わらないようにするため。

import type { NoteRepository } from "../../core/notes/noteRepository";
import { createNoteTools } from "../noteTools/createNoteTools";
import type { NoteTool } from "../noteTools/noteTool";

// 1 回に返す本文の長さ。ローカルの LLM の 32K トークン程度の文脈でも、ほかの会話と一緒に収まる大きさ。
export const MAX_NOTE_CHARACTERS = 30_000;

const TOOLS_RETURNING_LONG_TEXT = ["get_note", "get_note_blocks", "get_note_history", "read_attachment"];

const readInParts = (tool: NoteTool): NoteTool => ({
  ...tool,
  prepare: async (toolArguments) => {
    const requested = toolArguments.maxCharacters ?? MAX_NOTE_CHARACTERS;
    return tool.prepare({ ...toolArguments, maxCharacters: typeof requested === "number" ? Math.min(requested, MAX_NOTE_CHARACTERS) : requested });
  },
});

export function createChatNoteTools(repository: NoteRepository): NoteTool[] {
  return createNoteTools(repository, { includesPermanentDelete: true, changedBy: "ai", passesFileContents: false, includesExcerpts: true })
    .map((tool) => (TOOLS_RETURNING_LONG_TEXT.includes(tool.name) ? readInParts(tool) : tool));
}
