// いくつもの条件を重ねた、メモの絞り込み（MCP と AI のチャットの検索）。条件は全部に当てはまるものだけを残す。
// 画面の一覧は、左の列で選んだ 1 つの見方（noteQueries.ts の NoteView）で並べる。

import { isNotebookWithin, compareNotes, notebookNamesLookup, type NoteSortOrder, type NoteSummary, searchableNoteOf } from "./noteQueries";
import type { LiveNotebook } from "./noteRecords";
import { matchesNoteSearch, type NoteSearchQuery } from "./noteSearchQuery";

// 日時は ISO 8601。from はその時刻から、until はその時刻の前まで。
export type TimeRange = { from?: string; until?: string };

export type NoteFilter = {
  query: NoteSearchQuery;
  inTrash: boolean;
  // テンプレートかどうか。無ければどちらも。
  isTemplate?: boolean;
  // このノートブックのメモ。null は、どのノートブックにも入れていないメモ。
  notebookId?: string | null;
  // notebookId の中のノートブックのメモも含めるか。
  includesInnerNotebooks: boolean;
  pinned?: boolean;
  bookmarked?: boolean;
  hasAttachments?: boolean;
  updatedAt?: TimeRange;
  createdAt?: TimeRange;
};

const matchesFlag = (value: boolean, wanted: boolean | undefined): boolean => wanted === undefined || value === wanted;

// 比べる日時は、どれも UTC の同じ書き方（Date.toISOString）にそろっている。
const isInRange = (time: string, { from, until }: TimeRange = {}): boolean => (from === undefined || time >= from) && (until === undefined || time < until);

export function filterNotes(summaries: NoteSummary[], notebooks: LiveNotebook[], filter: NoteFilter, sortOrder: NoteSortOrder): NoteSummary[] {
  const notebookNamesOf = notebookNamesLookup(notebooks);
  const isInNotebook = (notebookId: string | null): boolean => {
    if (filter.notebookId === undefined || notebookId === filter.notebookId) {
      return true;
    }
    return filter.includesInnerNotebooks && notebookId !== null && filter.notebookId !== null && isNotebookWithin(notebooks, notebookId, filter.notebookId);
  };
  return summaries
    .filter((summary) => {
      const { content, updatedAt } = summary.note;
      return (content.trashedAt !== null) === filter.inTrash
        && matchesFlag(content.isTemplate, filter.isTemplate)
        && matchesFlag(content.pinned, filter.pinned)
        && matchesFlag(content.bookmarked, filter.bookmarked)
        && matchesFlag(content.attachments.length > 0, filter.hasAttachments)
        && isInRange(updatedAt, filter.updatedAt)
        && isInRange(content.createdAt, filter.createdAt)
        && isInNotebook(content.notebookId)
        && matchesNoteSearch(searchableNoteOf(summary), filter.query, notebookNamesOf);
    })
    .sort((left, right) => compareNotes(left.note, right.note, sortOrder));
}
