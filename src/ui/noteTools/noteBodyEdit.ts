// 今の本文を直すツールに共通の流れ。AI が読んだときの本文のままかを確かめ、案（noteBodyChange.ts）を作り、試すだけ（dryRun）なら
// 案の中身を返す。書くときは、前と後の状態を履歴に残し、後の状態には誰が変えたか（changedBy）を付ける。

import type { VersionChangedBy } from "../../core/local/localStore";
import type { LiveNote } from "../../core/notes/noteRecords";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { describeBodyChange } from "./bodyChangeReport";
import { isPartialBodyRevision, isRevisionOf, revisionLike } from "./bodyRevision";
import { applyBodyChange, type BodyChangeProposal, isBodyChangeCurrent } from "./noteBodyChange";
import { ALWAYS_CURRENT, NoteToolError, type NoteToolPreview, type PreparedNoteToolCall, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { optionalBoolean, optionalString } from "./toolArguments";

// AI が読んだあと（案を作ったあと）で本文が変わったときの知らせ。AI は読み直して、もう一度呼べる。
const STALE_BODY_MESSAGE = "the body changed after you read it, so nothing was written; read the note again and make your change to the new body";

export const BODY_REVISION_SCHEMA = { type: "string", description: "The bodyRevision that came with what you read (from get_note, get_note_blocks or get_table), or from the last call that wrote this body" };
export const OPTIONAL_BODY_REVISION_SCHEMA = { ...BODY_REVISION_SCHEMA, description: `${BODY_REVISION_SCHEMA.description}. Optional: when given, nothing is written if the body has changed since, and the result carries the new bodyRevision` };
export const DRY_RUN_SCHEMA = { type: "boolean", description: "true reports what would change and writes nothing" };

export function createBodyRevisionCheck(note: LiveNote, readRevision: string | undefined) {
  const isCurrent = (): boolean => readRevision === undefined || isRevisionOf(note.body, readRevision);
  return {
    isCurrent,
    ensureCurrent: () => {
      if (!isCurrent()) {
        throw new NoteToolError(STALE_BODY_MESSAGE);
      }
    },
    // 読んでいない本文の版を渡すと、読まずに書き換えられるようになるので、AI が版を渡してきたときだけ、書いたあとの版を返す。
    newRevision: () => (readRevision === undefined ? {} : { bodyRevision: revisionLike(note.body, readRevision) }),
  };
}

export function wholeBodyRevisionArgument(toolArguments: ToolArguments): string | undefined {
  const revision = optionalString(toolArguments, "bodyRevision");
  if (revision !== undefined && isPartialBodyRevision(revision)) {
    throw new NoteToolError("this bodyRevision came from reading only part of the body; read the whole body with get_note before replacing it, or change only the part you read");
  }
  return revision;
}

type BodyEdit = {
  note: LiveNote;
  toolArguments: ToolArguments;
  preview: (note: { noteId: string; title: string }) => NoteToolPreview;
  createChange: () => Promise<BodyChangeProposal>;
  // 直した所の前と後のほかに、結果に入れるもの。書いたあとの本文から作る（dryRun では、書く前の本文）。
  describeMore?: () => Record<string, unknown>;
};

export function createNoteBodyEditor({ repository, describeNoteAfterChange, trashWarnings }: NoteToolContext, changedBy: VersionChangedBy) {
  return async ({ note, toolArguments, preview, createChange, describeMore }: BodyEdit): Promise<PreparedNoteToolCall> => {
    const revision = createBodyRevisionCheck(note, optionalString(toolArguments, "bodyRevision"));
    revision.ensureCurrent();
    const bodyChange = await createChange();
    const describedNote = { noteId: note.id, title: titleOrFirstLine(note) };
    const describeResult = () => {
      const { warnings, ...change } = describeBodyChange(bodyChange);
      return { ...describeNoteAfterChange(note), ...revision.newRevision(), ...change, ...describeMore?.(), warnings: [...trashWarnings(note), ...warnings] };
    };
    if (optionalBoolean(toolArguments, "dryRun")) {
      return {
        preview: { kind: "checkBodyChange", ...describedNote },
        changesNothing: true,
        isCurrent: ALWAYS_CURRENT,
        run: async () => ({ dryRun: true, ...describeResult() }),
      };
    }
    const isCurrent = () => repository.note(note.id)?.body === note.body && isBodyChangeCurrent(note.body, bodyChange);
    const ensureCurrent = () => {
      if (!isCurrent()) {
        throw new NoteToolError(STALE_BODY_MESSAGE);
      }
    };
    return {
      preview: preview(describedNote),
      // 書式だけの変更は、Markdown の差分には出ない。差分の無い案を見せると「変更なし」に見えるので、渡さない。
      ...(bodyChange.isChanged && bodyChange.hunks.length === 0 ? {} : { bodyChange }),
      isCurrent,
      run: async () => {
        if (!bodyChange.isChanged) {
          return describeResult();
        }
        // 履歴に残すのを待つ間に、本文が変わることがある（エディタで書いている、ほかのデバイスから届く）。前と後で確かめる。
        ensureCurrent();
        await repository.captureVersionBeforeChange(note.id);
        ensureCurrent();
        applyBodyChange(note.body, bodyChange);
        // 履歴に残すのを待つ間に利用者が書いた分を、AI が知っていることにしないよう、書いた直後の版を返す。
        const result = describeResult();
        await repository.captureVersionAfterChange(note.id, changedBy);
        return { ...result, ...describeNoteAfterChange(note) };
      },
    };
  };
}

export type NoteBodyEditor = ReturnType<typeof createNoteBodyEditor>;
