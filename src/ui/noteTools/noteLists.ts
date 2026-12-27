// たくさんのメモを扱うツールに共通の、メモの並びの引数と、結果・会話の中のカードに並べる数の上限。

import type { LiveNote } from "../../core/notes/noteRecords";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { NoteToolError } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { ID_SCHEMA } from "./toolArguments";

// 結果に並べるメモの数の上限。件数は全部を数える。
export const MAX_LISTED_NOTES = 100;
// 会話の中のカードに並べる、メモのタイトルの数。
const MAX_PREVIEW_TITLES = 20;

export const NOTE_IDS_SCHEMA = { type: "array", items: ID_SCHEMA, description: "The ids of the notes" };

export function notesWithIds({ repository }: NoteToolContext, noteIds: string[]): LiveNote[] {
  const uniqueIds = [...new Set(noteIds)];
  const missing = uniqueIds.filter((noteId) => !repository.note(noteId));
  if (missing.length > 0) {
    throw new NoteToolError(`there is no note with the id ${missing.join(", ")}`);
  }
  if (uniqueIds.length === 0) {
    throw new NoteToolError("give at least one note id");
  }
  return uniqueIds.map((noteId) => repository.note(noteId)!);
}

export function noteListPreview(notes: LiveNote[]): { noteCount: number; titles: string[] } {
  return { noteCount: notes.length, titles: notes.slice(0, MAX_PREVIEW_TITLES).map(titleOrFirstLine) };
}
