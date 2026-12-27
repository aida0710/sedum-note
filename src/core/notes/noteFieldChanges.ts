// メモの本文のほかの項目（題、ノートブック、プロパティの値など）の、変える前と後。まとめて変えた記録（bulkChangeHistory.ts）に残し、
// 元に戻すときに使う。

import { PROPERTY_VALUE_FIELD_PREFIX, type PropertyValue } from "./noteProperties";
import type { NoteContent } from "./noteRecords";

const NOTE_FIELDS = ["title", "notebookId", "pinned", "bookmarked", "trashedAt", "isTemplate", "dueAt"] as const;
export type NoteFieldName = (typeof NOTE_FIELDS)[number];

// 項目の名前から値。プロパティの値は、記録に書くときの項目名（PROPERTY_VALUE_FIELD_PREFIX とプロパティの ID）で入れる。
export type NoteFieldValues = Record<string, PropertyValue>;
export type NoteFieldChange = { field: string; before: PropertyValue; after: PropertyValue };

export function noteFieldValuesOf(content: NoteContent): NoteFieldValues {
  return {
    ...Object.fromEntries(NOTE_FIELDS.map((field) => [field, content[field]])),
    ...Object.fromEntries(Object.entries(content.propertyValues).map(([propertyId, value]) => [PROPERTY_VALUE_FIELD_PREFIX + propertyId, value])),
  };
}

export function noteFieldChangesBetween(before: NoteFieldValues, after: NoteFieldValues): NoteFieldChange[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null }))
    .filter((change) => change.before !== change.after);
}
