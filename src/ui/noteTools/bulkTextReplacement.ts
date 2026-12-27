// たくさんのメモの本文の中の文字を、まとめて置き換える流れ。文字の置換（textReplacementTool.ts）とタグの名前の変更（tagRenameTool.ts）が使う。
// 変えるメモごとに、前と後の状態を履歴に残し、まとめて元に戻せるように記録する。

import type { JSONContent } from "@tiptap/core";
import type { VersionChangedBy } from "../../core/local/localStore";
import type { LiveNote } from "../../core/notes/noteRecords";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { bodyRevisionOf } from "./bodyRevision";
import { bodyJsonOf } from "./documentJson";
import { applyBodyChange, bodyChangeTo } from "./noteBodyChange";
import { MAX_LISTED_NOTES, noteListPreview } from "./noteLists";
import { ALWAYS_CURRENT, type NoteToolPreview, type PreparedNoteToolCall } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import type { ReplacedDocument } from "./textReplacement";

export type BulkReplacementPreview = { noteCount: number; replacementCount: number; titles: string[] };

type BulkReplacement = {
  toolName: string;
  notes: LiveNote[];
  replaceIn: (document: JSONContent) => ReplacedDocument;
  // 試すだけで、何も書かない。
  dryRun: boolean;
  preview: (described: BulkReplacementPreview) => NoteToolPreview;
  // 結果に添える注意。
  warnings?: string[];
};

type ReplacedNote = { note: LiveNote; replacementCount: number };

const totalCount = (replaced: ReplacedNote[]): number => replaced.reduce((total, { replacementCount }) => total + replacementCount, 0);

const describeReplaced = (replaced: ReplacedNote[]) => ({
  noteCount: replaced.length,
  replacementCount: totalCount(replaced),
  notes: replaced.slice(0, MAX_LISTED_NOTES).map(({ note, replacementCount }) => ({ noteId: note.id, title: titleOrFirstLine(note), replacementCount })),
});

export function createBulkTextReplacer({ repository, exportContext }: NoteToolContext, changedBy: VersionChangedBy) {
  return ({ toolName, notes, replaceIn, dryRun, preview, warnings = [] }: BulkReplacement): PreparedNoteToolCall => {
    const planned = notes
      .map((note) => ({ note, revision: bodyRevisionOf(note.body), replacementCount: replaceIn(bodyJsonOf(note.body)).replacementCount }))
      .filter(({ replacementCount }) => replacementCount > 0);
    const described = preview({ ...noteListPreview(planned.map(({ note }) => note)), replacementCount: totalCount(planned) });
    if (dryRun) {
      return { preview: described, changesNothing: true, isCurrent: ALWAYS_CURRENT, run: async () => ({ dryRun: true, ...describeReplaced(planned), warnings }) };
    }
    // 履歴に残すのを待つ間に本文が変わっていても、今の本文で探し直すので、書いている途中の編集は消えない。
    const replaceInNote = async (note: LiveNote): Promise<ReplacedNote> => {
      const { document, replacementCount } = replaceIn(bodyJsonOf(note.body));
      if (replacementCount > 0) {
        applyBodyChange(note.body, bodyChangeTo({ body: note.body, newDocument: document, exportContext }));
      }
      return { note, replacementCount };
    };
    return {
      preview: described,
      isCurrent: () => planned.every(({ note, revision }) => repository.note(note.id)?.body === note.body && bodyRevisionOf(note.body) === revision),
      run: async () => {
        const { bulkChangeId, result: replaced } = await repository.recordBulkChange({ toolName, changedBy }, async (changeNotes) => {
          const results: ReplacedNote[] = [];
          for (const { note } of planned) {
            results.push(await changeNotes({ noteIds: [note.id], changesBody: true }, () => replaceInNote(note)));
          }
          return results.filter(({ replacementCount }) => replacementCount > 0);
        });
        return { ...describeReplaced(replaced), bulkChangeId, warnings };
      },
    };
  };
}

export type BulkTextReplacer = ReturnType<typeof createBulkTextReplacer>;
