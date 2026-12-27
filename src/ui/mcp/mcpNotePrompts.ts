// MCP のプロンプト（クライアントの画面で、利用者が選んで送る定型の頼み方）。利用者が読んで選ぶものなので、文は画面の言語で書く。

import type { McpPrompt } from "../../core/mcp/mcpDefinition";
import { translate } from "../i18n/translate";

export function createMcpNotePrompts(): McpPrompt[] {
  return [
    {
      name: "summarize_note",
      title: translate("mcp.prompt.summarize"),
      description: translate("mcp.prompt.summarize.description"),
      arguments: [{ name: "note", title: translate("mcp.prompt.argument.note"), description: translate("mcp.prompt.argument.note.description"), required: true }],
      text: ({ note = "" }) => translate("mcp.prompt.summarize.text", { note }),
    },
    {
      name: "answer_from_notes",
      title: translate("mcp.prompt.answer"),
      description: translate("mcp.prompt.answer.description"),
      arguments: [{ name: "question", title: translate("mcp.prompt.argument.question"), description: translate("mcp.prompt.argument.question.description"), required: true }],
      text: ({ question = "" }) => translate("mcp.prompt.answer.text", { question }),
    },
    {
      name: "organize_notes",
      title: translate("mcp.prompt.organize"),
      description: translate("mcp.prompt.organize.description"),
      arguments: [{ name: "notebook", title: translate("mcp.prompt.argument.notebook"), description: translate("mcp.prompt.argument.notebook.description"), required: false }],
      text: ({ notebook = "" }) => (notebook.trim() === "" ? translate("mcp.prompt.organize.textForUnassigned") : translate("mcp.prompt.organize.text", { notebook })),
    },
  ];
}
