// メモを操作するツールの一覧。MCP（mcp/mcpNoteTools.ts）とアプリ内の AI のチャット（ai/）が、同じ一覧を使う。

import type { VersionChangedBy } from "../../core/local/localStore";
import { withCheckedArguments } from "./argumentValidation";
import { attachmentTools } from "./attachmentTools";
import { createBulkTextReplacer } from "./bulkTextReplacement";
import { bulkUndoTools } from "./bulkUndoTools";
import { dueItemTool } from "./dueItemTool";
import { notebookTools } from "./notebookTools";
import { noteFileTools } from "./noteFileTools";
import { noteHistoryTools } from "./noteHistoryTools";
import { noteLinkTool } from "./noteLinkTool";
import { savedSearchTools } from "./savedSearchTools";
import { tagRenameTool } from "./tagRenameTool";
import { noteChangeTools, permanentDeleteTool } from "./noteChangeTools";
import type { NoteTool } from "./noteTool";
import { createNoteToolContext } from "./noteToolContext";
import type { NoteToolRepository } from "./noteToolRepository";
import { createNoteBodyEditor } from "./noteBodyEdit";
import { noteBodyTools } from "./noteBodyTools";
import { noteBlocksEditTool, noteBlocksReadTool } from "./noteBlockTools";
import { noteReadTools } from "./noteReadTools";
import { tableEditTool, tableReadTool } from "./tableTools";
import { taskCheckTool } from "./taskCheckTool";
import { textReplacementTool } from "./textReplacementTool";

export type NoteToolOptions = {
  // 完全な削除（元に戻せない）のツールを一覧に入れるか。
  includesPermanentDelete: boolean;
  // ツールを使うもの。本文を変える前に残す履歴に、誰が変えたかとして書く。
  changedBy: Extract<VersionChangedBy, "ai" | "mcp">;
  // ファイルの中身をそのまま渡せる相手か（attachmentTools.ts）。渡せなければ、メモの書き出しと取り込み（noteFileTools.ts）も出さない。
  passesFileContents: boolean;
  // 検索などの一覧に、本文の抜き書き（題の無いメモの 1 行目も）を入れるか。
  includesExcerpts: boolean;
};

export function createNoteTools(repository: NoteToolRepository, options: NoteToolOptions): NoteTool[] {
  const context = createNoteToolContext(repository, options);
  const editNoteBody = createNoteBodyEditor(context, options.changedBy);
  const replaceTextInBulk = createBulkTextReplacer(context, options.changedBy);
  const tools = [
    ...noteReadTools(context),
    noteBlocksReadTool(context),
    noteLinkTool(context),
    dueItemTool(context),
    ...savedSearchTools(context),
    ...noteChangeTools(context, options.changedBy),
    ...notebookTools(context),
    ...noteBodyTools(context, editNoteBody, options.changedBy),
    noteBlocksEditTool(context, editNoteBody),
    taskCheckTool(context, editNoteBody),
    tableReadTool(context),
    tableEditTool(context, editNoteBody),
    ...attachmentTools(context, editNoteBody, options),
    textReplacementTool(context, replaceTextInBulk),
    tagRenameTool(context, replaceTextInBulk),
    ...noteHistoryTools(context),
    ...bulkUndoTools(context, options.changedBy),
    ...(options.passesFileContents ? noteFileTools(context) : []),
    ...(options.includesPermanentDelete ? [permanentDeleteTool(context)] : []),
  ];
  return tools.map(withCheckedArguments);
}
