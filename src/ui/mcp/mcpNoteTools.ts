// MCP のクライアント（AI）に見せる、メモの操作のツール。中身はアプリ内の AI のチャットと同じ（noteTools/）で、
// ここでは MCP のツールの形に写す。MCP では、準備（prepare）のあとすぐに行う（確認を出すかはクライアントが決める）。
//
// 本文は Markdown でやり取りする。添付は、本文の中では ID を指すリンク（sedum-note://attachment/<id>）で表す。
// 読んだ Markdown のリンクをそのまま書き戻せば、同じ添付が本文に戻る。

import { bytesToBase64 } from "../../core/crypto/base64";
import { McpToolError, McpToolMedia, type McpTool } from "../../core/mcp/mcpServer";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { createNoteTools } from "../noteTools/createNoteTools";
import { type NoteTool, NoteToolError, NoteToolMedia } from "../noteTools/noteTool";
import { MCP_TOOL_OUTPUT_SCHEMAS } from "./mcpToolOutputSchemas";

export type McpNoteToolOptions = {
  // 完全な削除（元に戻せない）のツールを出すか（MCP の設定の「完全な削除を許す」）。
  allowPermanentDelete: boolean;
};

function mcpToolOf(tool: NoteTool): McpTool {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: MCP_TOOL_OUTPUT_SCHEMAS[tool.name],
    readOnly: tool.category === "read",
    destructive: tool.destructiveHint,
    run: async (toolArguments) => {
      try {
        const prepared = await tool.prepare(toolArguments);
        const result = await prepared.run();
        return result instanceof NoteToolMedia ? new McpToolMedia(result.description, { mimeType: result.media.mimeType, base64: bytesToBase64(result.media.bytes) }) : result;
      } catch (error) {
        throw error instanceof NoteToolError ? new McpToolError(error.message) : error;
      }
    },
  };
}

export function createMcpNoteTools(repository: NoteRepository, options: McpNoteToolOptions): McpTool[] {
  return createNoteTools(repository, { includesPermanentDelete: options.allowPermanentDelete, changedBy: "mcp", passesFileContents: true }).map(mcpToolOf);
}

// クライアント（AI）に渡す、このサーバーの使い方。
export const NOTE_SERVER_INSTRUCTIONS =
  "Sedum Note: the user's end-to-end encrypted notes, available while the app is unlocked. " +
  "Find notes with search_notes, read one with get_note (the body is Markdown). " +
  "To add text use append_to_note, and to change a part use edit_note_text; replace_note_body takes the whole new body and the bodyRevision that get_note returned. " +
  "Long notes can be read and edited block by block (get_note_blocks, edit_note_blocks), and tables cell by cell (get_table, edit_table). " +
  "Titles, notebooks, due dates and property values change with update_note, or update_notes for many notes. " +
  "Notes go to the trash with move_notes_to_trash and can be restored. " +
  "Earlier versions of a note are in get_note_history, and undo_bulk_change undoes a call that changed many notes.";
