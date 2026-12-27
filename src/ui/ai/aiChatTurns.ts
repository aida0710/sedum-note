// 開いている会話の、AI とのやり取りを進める（画面によらない部分）。送った形（つなぎ先ごとの入れ物）を、会話を開いている
// 間だけ持ち、発言ごとにループ（aiAgentLoop.ts）を回す。
// つなぎ先（種類・モデル・キー・URL）が変わったときと、残した会話を開き直したときは、送った形を文だけの会話から
// 作り直す（Claude の thinking ブロックは、作り直した会話では使えないため入れない）。

import type { NoteRepository } from "../../core/notes/noteRepository";
import type { AiSettings, AiToolPermissions } from "../../core/vault/aiSettings";
import { bodyToMarkdown } from "../markdown/markdownDocument";
import { markdownExportContextOf } from "../markdown/repositoryMarkdownContext";
import type { NoteTool } from "../noteTools/noteTool";
import { type AgentTurnOutcome, runAgentTurn } from "./aiAgentLoop";
import { bodyRevisionOf } from "../noteTools/bodyRevision";
import { createChatNoteTools } from "./aiChatNoteTools";
import { type AiChatMessage, type ReadNoteForAi, SYSTEM_PROMPT, textMessagesOf, userMessageContent } from "./aiConversation";
import { type AiToolActivity, createToolCallRunner, type RequestApproval } from "./aiToolCalls";
import type { AiTextMessage, AiTranscript } from "./aiTranscript";
import { type ClaudeConnection, ClaudeTranscript } from "./claudeTranscript";
import { type OpenAiCompatibleConnection, OpenAiCompatibleTranscript } from "./openAiCompatibleTranscript";

type AiConnection = { provider: "claude"; claude: ClaudeConnection } | { provider: "openAiCompatible"; openAiCompatible: OpenAiCompatibleConnection };

function connectionOf(settings: AiSettings): AiConnection {
  if (settings.provider === "claude") {
    const { apiKey, model, models } = settings.claude;
    return { provider: "claude", claude: { apiKey, model, maxOutputTokens: models.find((option) => option.id === model)?.maxOutputTokens ?? null } };
  }
  const { baseUrl, apiKey, model } = settings.openAiCompatible;
  return { provider: "openAiCompatible", openAiCompatible: { baseUrl, apiKey, model } };
}

// 中身は文字と数だけなので、JSON にして比べる（項目の並びは connectionOf がいつも同じに作る）。
const sameConnection = (left: AiConnection, right: AiConnection): boolean => JSON.stringify(left) === JSON.stringify(right);

function createTranscript(connection: AiConnection, tools: NoteTool[], previousMessages: AiTextMessage[]): AiTranscript {
  const definitions = { system: SYSTEM_PROMPT, tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })), previousMessages };
  return connection.provider === "claude" ? new ClaudeTranscript(connection.claude, definitions) : new OpenAiCompatibleTranscript(connection.openAiCompatible, definitions);
}

// 開いている会話の、送った形と、それに結び付いたもの。
type OpenedTranscript = { connection: AiConnection; transcript: AiTranscript; tools: NoteTool[] };

export type AiTurnInput = {
  settings: AiSettings;
  // 今回の発言より前の会話（送った形を作り直すときに使う）。
  previousMessages: AiChatMessage[];
  message: Extract<AiChatMessage, { role: "user" }>;
  // その時点の許可（会話の途中で設定を変えたら、次の呼び出しから効く）。
  permissions: () => AiToolPermissions;
  requestApproval: RequestApproval;
  onText: (text: string) => void;
  onToolCallStart: (toolName: string) => void;
  onActivity: (activity: AiToolActivity) => void;
  signal: AbortSignal;
};

export class AiChatTurns {
  readonly #repository: NoteRepository;
  #opened: OpenedTranscript | null = null;

  constructor(repository: NoteRepository) {
    this.#repository = repository;
  }

  // 新しい会話を始めた、残した会話を開いた: 送った形を捨てる（次の発言で、画面の会話から作り直す）。
  forgetTranscript(): void {
    this.#opened = null;
  }

  async runTurn(input: AiTurnInput): Promise<AgentTurnOutcome> {
    const opened = this.#openedFor(connectionOf(input.settings), input.previousMessages);
    opened.transcript.addUserMessage(userMessageContent(input.message, this.#readNote));
    const runToolCalls = createToolCallRunner({ tools: opened.tools, permissions: input.permissions, requestApproval: input.requestApproval, onActivity: input.onActivity });
    return runAgentTurn({ transcript: opened.transcript, runToolCalls, onText: input.onText, onToolCallStart: input.onToolCallStart, signal: input.signal });
  }

  #openedFor(connection: AiConnection, previousMessages: AiChatMessage[]): OpenedTranscript {
    if (this.#opened && sameConnection(this.#opened.connection, connection)) {
      return this.#opened;
    }
    const tools = createChatNoteTools(this.#repository);
    const transcript = createTranscript(connection, tools, textMessagesOf(previousMessages, this.#readNote));
    this.#opened = { connection, transcript, tools };
    return this.#opened;
  }

  // 添えたメモの、今の題と本文を読む。
  readonly #readNote: ReadNoteForAi = (noteId) => {
    const note = this.#repository.note(noteId);
    return note
      ? { title: note.content.title, markdown: bodyToMarkdown(note.body, markdownExportContextOf(this.#repository)), bodyRevision: bodyRevisionOf(note.body) }
      : null;
  };
}
