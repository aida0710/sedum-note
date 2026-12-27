// メモを操作するツールの決まり。MCP のクライアント（mcp/mcpNoteTools.ts）と、アプリ内の AI のチャット（ai/）の
// 両方が、同じツールを使う。つなぎ方（MCP のプロトコル、Claude・OpenAI 互換の API）にはよらない。
//
// ツールの呼び出しは 2 段に分ける。prepare で引数を確かめ、何をするか（preview）を決め、run で実際に行う。
// MCP は prepare のあとすぐ run する。チャットは、設定の許可（ai/aiToolCalls.ts）に従って、
// 聞いてから run するか、聞かずに run するか、run せずに断る。

import type { PropertyType } from "../../core/notes/noteProperties";
import type { BodyChangeProposal } from "./noteBodyChange";
import type { ShownFieldChange } from "./noteFieldArguments";
import type { ShownNotebookChange } from "./notebookTools";
import type { TableOperation } from "./tableTools";

// ツールの種類。チャットの許可は、この種類ごとに設定で選ぶ（読む・作る/直す・ゴミ箱とノートブックの削除・完全な削除）。
export type NoteToolCategory = "read" | "edit" | "trash" | "permanentDelete";

export type ToolArguments = Record<string, unknown>;

// 呼び出し側に伝える失敗（引数が違う、対象が無い、など）。AI はこの文を読んで、呼び方を直せる。
export class NoteToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoteToolError";
  }
}

// 文字にできない結果（写真）。渡し方は、ツールを使う側が決める。
export class NoteToolMedia {
  constructor(readonly description: Record<string, unknown>, readonly media: { mimeType: string; bytes: Uint8Array }) {}
}

// 承認のカードと、会話の中の活動の行に出す、呼び出しの中身。メモの本文の写しは入れない（会話に残すため）。
export type NoteToolPreview =
  | { kind: "searchNotes"; query: string | null; notebookName: string | null; tag: string | null; inTrash: boolean }
  | { kind: "readNote"; noteId: string; title: string }
  | { kind: "listNotebooks" }
  | { kind: "listTags" }
  | { kind: "createNote"; title: string; notebookName: string; characterCount: number }
  | { kind: "updateNote"; noteId: string; title: string; changes: ShownFieldChange[] }
  | { kind: "updateNotes"; noteCount: number; updates: Array<{ title: string; changes: ShownFieldChange[] }> }
  | { kind: "duplicateNote" | "createNoteFromTemplate"; noteId: string; title: string }
  | { kind: "mergeNotes"; noteId: string; title: string; noteCount: number; titles: string[] }
  | { kind: "appendToNote"; noteId: string; title: string; characterCount: number; heading?: string; atStart?: boolean }
  | { kind: "replaceNoteBody" | "checkBodyChange" | "readNoteBlocks"; noteId: string; title: string }
  | { kind: "editTable"; noteId: string; title: string; operation: TableOperation }
  | { kind: "listAttachments" }
  | { kind: "readAttachment" | "addAttachment"; noteId: string; title: string; fileName: string }
  | { kind: "updateAttachment"; noteId: string; title: string; fileName: string; newFileName: string }
  | { kind: "checkTasks"; noteId: string; title: string; taskCount: number; checked: boolean }
  | { kind: "replaceTextInNotes" | "checkTextReplacement"; oldText: string; newText: string; noteCount: number; replacementCount: number; titles: string[] }
  | { kind: "renameTag" | "checkTagRename"; tag: string; newTag: string; noteCount: number; replacementCount: number; titles: string[] }
  | { kind: "listNoteLinks"; brokenOnly: boolean }
  | { kind: "readNoteLinks" | "readNoteHistory"; noteId: string; title: string }
  | { kind: "listDueItems" | "listSavedSearches" | "listBulkChanges" | "createBackup" }
  | { kind: "createSavedSearch" | "deleteSavedSearch"; name: string }
  | { kind: "restoreNoteVersion"; noteId: string; title: string; writtenAt: string }
  | { kind: "importNotes"; fileNames: string[] }
  | { kind: "exportNotes" | "undoBulkChange" | "moveNotesToTrash" | "restoreNotesFromTrash"; noteCount: number; titles: string[] }
  | { kind: "moveNoteToTrash" | "restoreNoteFromTrash" | "deleteNotePermanently"; noteId: string; title: string }
  | { kind: "createNotebook"; name: string; parentName: string | null }
  | { kind: "renameNotebook"; notebookId: string; before: string; after: string }
  | { kind: "updateNotebook"; notebookId: string; name: string; changes: ShownNotebookChange[] }
  | { kind: "addNotebookProperty" | "changeNotebookProperty"; notebookId: string; notebookName: string; propertyName: string; type: PropertyType; options: string[] }
  | { kind: "deleteNotebookProperty"; notebookId: string; notebookName: string; propertyName: string }
  | { kind: "deleteNotebook"; notebookId: string; name: string; noteCount: number; childCount: number };

export type PreparedNoteToolCall = {
  preview: NoteToolPreview;
  // 本文の差分の案（1 つのメモの本文を直すツールだけ）。承認のカードで、変わるブロックの前と後を見せるのに使う。会話には残さない。
  bodyChange?: BodyChangeProposal;
  // 新しく書き足す本文（作るメモの本文、追記）。bodyChange と同じく、承認のカードで見せるだけで、会話には残さない。
  addedMarkdown?: string;
  // 変えるツールの呼び出しだが、試すだけで何も変えない（dryRun）。
  changesNothing?: boolean;
  // 準備したあとで、対象が変わっていないか。変わっていたら run しない（本文の差分の案など、準備のときの中身に頼る呼び出し）。
  isCurrent: () => boolean;
  // 実際に行い、呼び出し側へ返す結果（JSON にできる値か NoteToolMedia）を返す。
  run: () => Promise<unknown>;
};

export type NoteTool = {
  name: string;
  title: string;
  description: string;
  // 引数の JSON Schema（type は object）。数の範囲（minimum・maximum）は書かない（Claude の strict が対応していないため）。範囲は説明に書き、コードで丸める。
  inputSchema: Record<string, unknown>;
  category: NoteToolCategory;
  // MCP のクライアントに伝える、元に戻せない変更をするか（確認の出し方の手がかり）。
  destructiveHint: boolean;
  prepare: (toolArguments: ToolArguments) => Promise<PreparedNoteToolCall>;
};

// 準備のときの中身に頼らない呼び出し（いつ run しても同じ）。
export const ALWAYS_CURRENT = (): boolean => true;
