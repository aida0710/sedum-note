// 一覧・タブ・リンクなど、画面でメモを指すときに出す名前。題、無ければ本文の 1 行目、それも無ければ「無題のメモ」。

import type { LiveNote } from "../../core/notes/noteRecords";
import type { NoteRepository } from "../../core/notes/noteRepository";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { translate } from "../i18n/translate";

export function noteDisplayTitle(note: Pick<LiveNote, "content" | "body">): string {
  return titleOrFirstLine(note) || translate("sidebar.untitled");
}

// ID で指すメモの名前。もう無いメモなら「無題のメモ」。
export function displayTitleOfNoteId(repository: NoteRepository, noteId: string): string {
  const note = repository.note(noteId);
  return note ? noteDisplayTitle(note) : translate("sidebar.untitled");
}
