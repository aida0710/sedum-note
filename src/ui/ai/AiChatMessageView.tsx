// チャットの 1 つの発言。利用者の発言は、添えた文脈と文（打ったままの文字）。AI の答えは、文（Markdown として表示する）と
// ツールの呼び出しの行が届いた順に並び、答え終えたら、文をコピーしたり、開いているメモに入れたりするボタンを出す
// （コピーして入れるのは、表示した形でなく Markdown の文）。

import { FileText, TextSelect } from "lucide-react";
import { translate } from "../i18n/translate";
import { type AiAttachment, type AiChatMessage, answerTextOf } from "./aiConversation";
import { AiMarkdown } from "./AiMarkdown";
import { AiToolActivityLine } from "./AiToolActivityLine";
import { ICON_SIZE } from "../shared/iconSizes";

type AttachmentChipsProps = Pick<AiChatMessageViewProps, "displayTitleOf"> & { attachments: AiAttachment[] };

function AttachmentChips({ attachments, displayTitleOf }: AttachmentChipsProps) {
  return (
    <div className="ai-context">
      {attachments.map((attachment, index) => (
        <span key={index} className="chip">
          {attachment.kind === "note" ? <FileText size={ICON_SIZE.chip} /> : <TextSelect size={ICON_SIZE.chip} />}
          {attachment.kind === "note" ? attachment.title || displayTitleOf(attachment.noteId) : translate("ai.selectionChip", { count: attachment.text.length })}
        </span>
      ))}
    </div>
  );
}

// 答えの文に対してできること（答え終えた答えだけに出す）。開いているメモが無い、書き換えられないときは、コピーだけ。
export type AnswerActions = {
  canInsert: boolean;
  // 答えのすぐ前の発言に、入れ替えられる選択範囲があるか。
  canReplaceSelection: boolean;
  onReplaceSelection: (answer: string) => void;
  onInsertAtCursor: (answer: string) => void;
  onAppend: (answer: string) => void;
};

type AiChatMessageViewProps = {
  message: AiChatMessage;
  // 答えを受け取っている途中か。
  isReceiving: boolean;
  answerActions: AnswerActions;
  noteExists: (noteId: string) => boolean;
  // 題を付けずに添えたメモの、今の名前。
  displayTitleOf: (noteId: string) => string;
  onOpenNote: (noteId: string) => void;
  onOpenAiSettings: () => void;
};

export function AiChatMessageView({ message, isReceiving, answerActions, noteExists, displayTitleOf, onOpenNote, onOpenAiSettings }: AiChatMessageViewProps) {
  if (message.role === "user") {
    return (
      <div className="ai-message user">
        {message.attachments.length > 0 && <AttachmentChips attachments={message.attachments} displayTitleOf={displayTitleOf} />}
        <div className="ai-message-text">{message.text}</div>
      </div>
    );
  }
  const answer = answerTextOf(message);
  return (
    <div className="ai-message assistant">
      {message.parts.length === 0 && isReceiving && <div className="ai-message-text">{translate("ai.waiting")}</div>}
      {message.parts.map((part, index) => (part.kind === "text"
        ? <AiMarkdown key={index} text={part.text} />
        : <AiToolActivityLine key={part.activity.toolCallId} activity={part.activity} noteExists={noteExists} onOpenNote={onOpenNote} onOpenAiSettings={onOpenAiSettings} />))}
      {message.answeredWithoutTools && <p className="hint">{translate("ai.answeredWithoutTools")}</p>}
      {answer !== "" && !isReceiving && (
        <div className="ai-message-actions">
          <button type="button" className="text-button" onClick={() => void navigator.clipboard.writeText(answer)}>{translate("ai.copy")}</button>
          {answerActions.canReplaceSelection && <button type="button" className="text-button" onClick={() => answerActions.onReplaceSelection(answer)}>{translate("ai.replaceSelection")}</button>}
          {answerActions.canInsert && (
            <>
              <button type="button" className="text-button" onClick={() => answerActions.onInsertAtCursor(answer)}>{translate("ai.insertAtCursor")}</button>
              <button type="button" className="text-button" onClick={() => answerActions.onAppend(answer)}>{translate("ai.append")}</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
