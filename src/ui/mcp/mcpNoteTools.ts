// MCP のクライアント（AI）に見せる、メモの操作のツール。中身はアプリ内の AI のチャットと同じ（noteTools/）で、
// ここでは MCP のツールの形に写し、クライアントごとの設定（使わせるツール、変更の前に確かめるか）に従って動かす。
//
// 本文は Markdown でやり取りする。添付は、本文の中では ID を指すリンク（sedum-note://attachment/<id>）で表す。
// 読んだ Markdown のリンクをそのまま書き戻せば、同じ添付が本文に戻る。

import { bytesToBase64 } from "../../core/crypto/base64";
import { McpToolError, McpToolMedia, type McpTool } from "../../core/mcp/mcpDefinition";
import type { AiToolPermissions } from "../../core/vault/aiSettings";
import type { McpCallOutcome } from "../../core/vault/mcpCallLog";
import type { McpClient } from "../../core/vault/mcpSettings";
import { createNoteTools } from "../noteTools/createNoteTools";
import { type NoteTool, NoteToolError, NoteToolMedia, type NoteToolPreview, type PreparedNoteToolCall, type ToolArguments } from "../noteTools/noteTool";
import type { NoteToolRepository } from "../noteTools/noteToolRepository";
import type { SavedBackup } from "../shared/saveBackupFile";
import { backupTool } from "./backupTool";
import type { McpCallOrder } from "./mcpCallOrder";
import { MCP_TOOL_OUTPUT_SCHEMAS } from "./mcpToolOutputSchemas";

// すべてのメモを扱う（import_notes は、一番上の階層にメモを作る）ので、使えるノートブックを絞ったクライアントには出さない。
const TOOLS_FOR_ALL_NOTES = ["import_notes", "create_backup"];

// unanswered は、窓口が待てる間に利用者が答えなかった。
export type McpApprovalAnswer = "approved" | "rejected" | "unanswered";
export type McpApprovalQuestion = { toolName: string } & Pick<PreparedNoteToolCall, "preview" | "bodyChange" | "addedMarkdown">;
export type McpCallReport = { toolName: string; preview: NoteToolPreview | null; outcome: McpCallOutcome };

type McpNoteToolOptions = {
  // 使えるノートブックは、渡す repository の側で絞っておく（noteTools/notebookLimitedRepository.ts）。
  client: McpClient;
  inOrder: McpCallOrder["inOrder"];
  // アプリの画面で、行ってよいかを利用者に聞く。
  requestApproval: (question: McpApprovalQuestion) => Promise<McpApprovalAnswer>;
  reportCall: (report: McpCallReport) => void;
  // バックアップを作り、保存する場所をアプリの画面で選んでもらう。
  saveBackup: () => Promise<SavedBackup>;
};

const REFUSAL_MESSAGES: Record<Exclude<McpApprovalAnswer, "approved">, string> = {
  rejected: "The user did not approve this call in Sedum Note. Nothing was changed.",
  unanswered: "The user did not answer the question shown in Sedum Note in time. Nothing was changed. Ask the user to look at Sedum Note, then make the call again.",
};
const STALE_MESSAGE = "The target changed while the user was reviewing this call, so it was not run. Nothing was changed. Read it again and retry if still needed.";

class ApprovalRefusal extends NoteToolError {}

// 読むだけのクライアントには、変更を許可しない。
export function permissionsOf({ readOnly, permissions }: McpClient): AiToolPermissions {
  return readOnly ? { ...permissions, edit: "deny", trash: "deny", permanentDelete: "deny" } : permissions;
}

type StartedCall = { state: "finished"; result: unknown } | { state: "awaitingApproval"; prepared: PreparedNoteToolCall };

// 利用者が許可したら、行う処理を返す。許可しなかったら投げる。
async function approvedCall(toolName: string, prepared: PreparedNoteToolCall, requestApproval: McpNoteToolOptions["requestApproval"]): Promise<() => Promise<unknown>> {
  const { preview, bodyChange, addedMarkdown } = prepared;
  const answer = await requestApproval({ toolName, preview, bodyChange, addedMarkdown });
  if (answer !== "approved") {
    throw new ApprovalRefusal(REFUSAL_MESSAGES[answer]);
  }
  return async () => {
    if (!prepared.isCurrent()) {
      throw new NoteToolError(STALE_MESSAGE);
    }
    return prepared.run();
  };
}

async function callNoteTool(tool: NoteTool, toolArguments: ToolArguments, { client, inOrder, requestApproval, reportCall }: McpNoteToolOptions): Promise<unknown> {
  const asks = permissionsOf(client)[tool.category] === "ask";
  const isReading = tool.category === "read";
  const run = <Result>(work: () => Promise<Result>): Promise<Result> => (isReading ? work() : inOrder(work));
  let preview: NoteToolPreview | null = null;
  try {
    // 聞かない呼び出しは、準備から行い終えるまでを続けて行う。聞く呼び出しは、答えを待つ間にほかの変更を待たせないよう、順番を譲る。
    const started = await run(async (): Promise<StartedCall> => {
      const prepared = await tool.prepare(toolArguments);
      ({ preview } = prepared);
      return asks && !prepared.changesNothing ? { state: "awaitingApproval", prepared } : { state: "finished", result: await prepared.run() };
    });
    const result = started.state === "finished" ? started.result : await run(await approvedCall(tool.name, started.prepared, requestApproval));
    reportCall({ toolName: tool.name, preview, outcome: "done" });
    return result;
  } catch (error) {
    reportCall({ toolName: tool.name, preview, outcome: error instanceof ApprovalRefusal ? "rejected" : "failed" });
    throw error;
  }
}

function mcpToolOf(tool: NoteTool, options: McpNoteToolOptions): McpTool {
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
        const result = await callNoteTool(tool, toolArguments, options);
        return result instanceof NoteToolMedia ? new McpToolMedia(result.description, { mimeType: result.media.mimeType, base64: bytesToBase64(result.media.bytes) }) : result;
      } catch (error) {
        throw error instanceof NoteToolError ? new McpToolError(error.message) : error;
      }
    },
  };
}

// 許可と使えるノートブックの設定で、使わせられるツール（この中から、使わせないツールを設定の画面で選ぶ）。
export function permittedNoteTools(repository: NoteToolRepository, { client, saveBackup }: Pick<McpNoteToolOptions, "client" | "saveBackup">): NoteTool[] {
  const permissions = permissionsOf(client);
  const noteTools = createNoteTools(repository, { includesPermanentDelete: true, changedBy: "mcp", passesFileContents: true, includesExcerpts: client.includesExcerpts });
  return [...noteTools, backupTool(saveBackup)]
    .filter(({ name, category }) => permissions[category] !== "deny" && (client.notebookIds === null || !TOOLS_FOR_ALL_NOTES.includes(name)));
}

// 使わせないツールは、断るのではなく、初めから一覧に出さない。
export function createMcpNoteTools(repository: NoteToolRepository, options: McpNoteToolOptions): McpTool[] {
  return permittedNoteTools(repository, options)
    .filter(({ name }) => !options.client.disabledTools.includes(name))
    .map((tool) => mcpToolOf(tool, options));
}

const SERVER_INSTRUCTIONS =
  "Sedum Note: the user's end-to-end encrypted notes, available while the app is unlocked. " +
  "Find notes with search_notes, read one with get_note (the body is Markdown). " +
  "To add text use append_to_note, and to change a part use edit_note_text; replace_note_body takes the whole new body and the bodyRevision that get_note returned. " +
  "Long notes can be read and edited block by block (get_note_blocks, edit_note_blocks), and tables cell by cell (get_table, edit_table). " +
  "Titles, notebooks, due dates and property values change with update_note, or update_notes for many notes. " +
  "Notes go to the trash with move_notes_to_trash and can be restored. " +
  "Earlier versions of a note are in get_note_history, and undo_bulk_change undoes a call that changed many notes.";
const READ_ONLY_INSTRUCTIONS = "The user lets this client only read notes, so the tools that change them are not listed.";
const LIMITED_NOTEBOOKS_INSTRUCTIONS = "The user lets this client use only some notebooks (list_notebooks shows them). Notes elsewhere stay hidden, and new notes need the notebookId of one of them.";
const ASKING_INSTRUCTIONS = "Some calls wait until the user approves them in the Sedum Note window.";

// クライアント（AI）に渡す、このサーバーの使い方。
export function serverInstructionsFor(client: McpClient): string {
  return [
    SERVER_INSTRUCTIONS,
    ...(client.readOnly ? [READ_ONLY_INSTRUCTIONS] : []),
    ...(client.notebookIds === null ? [] : [LIMITED_NOTEBOOKS_INSTRUCTIONS]),
    ...(Object.values(permissionsOf(client)).includes("ask") ? [ASKING_INSTRUCTIONS] : []),
  ].join(" ");
}
