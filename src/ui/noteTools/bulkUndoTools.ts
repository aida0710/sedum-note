// たくさんのメモを 1 回で変えた記録を一覧にするツールと、まとめて元に戻すツール。

import type { VersionChangedBy } from "../../core/local/localStore";
import type { BulkChange } from "../../core/notes/bulkChangeHistory";
import { PROPERTY_VALUE_FIELD_PREFIX } from "../../core/notes/noteProperties";
import type { LiveNote } from "../../core/notes/noteRecords";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { MAX_LISTED_NOTES, noteListPreview } from "./noteLists";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { ID_SCHEMA, objectSchema } from "./toolArguments";

// まとめて変えるツールの説明に添える文。
export const UNDO_HINT = "The result has a bulkChangeId; undo_bulk_change takes it to undo the whole call.";

export function bulkUndoTools({ repository }: NoteToolContext, changedBy: VersionChangedBy): NoteTool[] {
  const changedNotesOf = ({ notes }: BulkChange): LiveNote[] => notes.flatMap(({ noteId }) => repository.note(noteId) ?? []);
  // 項目の名前を、ツールの引数の名前にする。
  const fieldName = (field: string): string => (field.startsWith(PROPERTY_VALUE_FIELD_PREFIX) ? "properties" : field === "trashedAt" ? "trash" : field);
  return [
    {
      name: "list_bulk_changes",
      title: "List changes made to many notes at once",
      description: "Lists the recent tool calls that changed many notes at once on this device and have not been undone, newest first.",
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({}),
      prepare: async () => ({
        preview: { kind: "listBulkChanges" },
        isCurrent: ALWAYS_CURRENT,
        run: async () => ({
          bulkChanges: (await repository.bulkChanges()).map((change) => ({
            bulkChangeId: change.id, tool: change.toolName, changedAt: change.changedAt, changedBy: change.changedBy, ...noteListPreview(changedNotesOf(change)),
          })),
        }),
      }),
    },
    {
      name: "undo_bulk_change",
      title: "Undo a change made to many notes at once",
      description: "Puts every note that one bulk change touched back as it was before it. What was changed again since then is left as it is now and listed in keptNotes.",
      category: "edit",
      destructiveHint: true,
      inputSchema: objectSchema({ bulkChangeId: ID_SCHEMA }, ["bulkChangeId"]),
      prepare: async (toolArguments) => {
        const change = (await repository.bulkChanges()).find(({ id }) => id === toolArguments.bulkChangeId);
        if (!change) {
          throw new NoteToolError("there is no bulk change with that id; it may have been undone already (see list_bulk_changes)");
        }
        return {
          preview: { kind: "undoBulkChange", ...noteListPreview(changedNotesOf(change)) },
          isCurrent: ALWAYS_CURRENT,
          run: async () => {
            const undone = (await repository.undoBulkChange(change.id, changedBy)).filter(({ noteId }) => repository.note(noteId));
            const kept = undone.filter(({ keptFields }) => keptFields.length > 0);
            return {
              undoneNoteCount: undone.length - kept.length,
              keptNotes: kept.slice(0, MAX_LISTED_NOTES).map(({ noteId, keptFields }) => ({ noteId, title: titleOrFirstLine(repository.note(noteId)!), changedSince: [...new Set(keptFields.map(fieldName))] })),
            };
          },
        };
      },
    },
  ];
}
