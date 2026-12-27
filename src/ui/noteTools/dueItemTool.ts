// 期限のあるもの（メモの期限と、チェックリストの項目の期限）を一覧にするツール。

import { type DueGroup, dueItemsOf, groupDueItems, DUE_GROUPS } from "../../core/notes/dueItems";
import { DUE_MARK, dueTimeAsDate } from "../../core/notes/dueTimes";
import { summarizeNote } from "../../core/notes/noteQueries";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { MAX_LISTED_NOTES } from "./noteLists";
import { ALWAYS_CURRENT, type NoteTool } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { objectSchema, optionalTime } from "./toolArguments";

export function dueItemTool({ repository }: NoteToolContext): NoteTool {
  return {
    name: "list_due_items",
    title: "List what is due",
    description: `Lists the notes with a due date and the checklist items with one, earliest first. status is overdue, today, upcoming or done. Set the due date of a note with update_note; an item has its own in its text, as in "- [ ] Call the bank ${DUE_MARK} 2026-12-31 18:00".`,
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({
      status: { type: "string", enum: DUE_GROUPS, description: "Only what has this status. Without it, everything that is not done" },
      dueFrom: { type: "string", description: "Due at or after this: a date (2026-12-31, in the user's time zone) or an ISO 8601 time" },
      dueUntil: { type: "string", description: "Due before this" },
    }),
    prepare: async (toolArguments) => {
      const statuses = toolArguments.status === undefined ? DUE_GROUPS.filter((status) => status !== "done") : [toolArguments.status as DueGroup];
      const [from, until] = [optionalTime(toolArguments, "dueFrom"), optionalTime(toolArguments, "dueUntil")];
      const isInRange = (dueAt: string): boolean => {
        const time = dueTimeAsDate(dueAt)?.toISOString() ?? "";
        return (from === undefined || time >= from) && (until === undefined || time < until);
      };
      return {
        preview: { kind: "listDueItems" },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const groups = groupDueItems(dueItemsOf(repository.notes().map(summarizeNote)), new Date());
          const items = statuses.flatMap((status) => groups[status].filter(({ dueAt }) => isInRange(dueAt)).map(({ noteId, dueAt, task }) => ({
            noteId, title: titleOrFirstLine(repository.note(noteId)!), dueAt, status, ...(task === null ? {} : { task: task.text }),
          })));
          return { totalCount: items.length, items: items.slice(0, MAX_LISTED_NOTES) };
        },
      };
    },
  };
}
