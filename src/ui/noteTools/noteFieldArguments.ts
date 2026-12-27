// メモの本文のほかの項目（題、ノートブック、期限、プロパティの値など）を変える引数。1 件を変えるツールと、まとめて変えるツールが使う。

import { DEFAULT_DUE_TIME_OF_DAY, isDueTime } from "../../core/notes/dueTimes";
import { type PropertyDefinition, type PropertyValue, propertyValueFromText } from "../../core/notes/noteProperties";
import type { LiveNote } from "../../core/notes/noteRecords";
import type { NoteChanges } from "../../core/notes/noteRepository";
import { NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { DATE_ONLY, NULLABLE_ID_SCHEMA, objectSchema, optionalBoolean, optionalString } from "./toolArguments";

export const NOTE_FIELD_PROPERTIES = {
  title: { type: "string" },
  notebookId: { ...NULLABLE_ID_SCHEMA, description: "The notebook to move the note to (a note is in one notebook at most). null moves it out of every notebook" },
  pinned: { type: "boolean" },
  bookmarked: { type: "boolean" },
  isTemplate: { type: "boolean", description: "true makes the note a template, false turns it back into an ordinary note" },
  dueAt: { type: ["string", "null"], description: `When the user is reminded of the note, in their local time: 2026-12-31T18:00, or 2026-12-31 for ${DEFAULT_DUE_TIME_OF_DAY}. null removes it` },
  properties: {
    type: "array",
    description: "Property values to set; the others stay as they are. list_notebooks shows the properties each notebook defines",
    items: objectSchema({
      name: { type: "string", description: "The name or id of the property" },
      value: { type: ["string", "number", "boolean", "null"], description: "A date is 2026-12-31, a select is one of its options, and null clears the value" },
    }, ["name", "value"]),
  },
};

// 承認のカードに出す、変える項目と前後の値。真偽値は yes か no、値が無ければ空の文字にする。name は、プロパティの名前。
export type ShownFieldChange = {
  field: "title" | "notebook" | "pinned" | "bookmarked" | "template" | "dueAt" | "property";
  name?: string;
  before: string;
  after: string;
};

export type NoteFieldEdit = {
  changes: NoteChanges;
  propertyValues: Array<{ propertyId: string; value: PropertyValue }>;
  shown: ShownFieldChange[];
};

const yesNo = (value: boolean): string => (value ? "yes" : "no");
const isRealDate = (text: string): boolean => DATE_ONLY.test(text) && isDueTime(`${text}T00:00`);

function dueAtArgument(toolArguments: ToolArguments): string | null | undefined {
  if (toolArguments.dueAt === null) {
    return null;
  }
  const text = optionalString(toolArguments, "dueAt");
  const dueAt = text !== undefined && DATE_ONLY.test(text) ? `${text}T${DEFAULT_DUE_TIME_OF_DAY}` : text;
  if (dueAt !== undefined && !isDueTime(dueAt)) {
    throw new NoteToolError("dueAt must be a real date and time such as 2026-12-31T18:00, without a time zone");
  }
  return dueAt;
}

const EXPECTED_VALUES: Record<PropertyDefinition["type"], (property: PropertyDefinition) => string> = {
  text: () => "text",
  number: () => "a number",
  date: () => "a date such as 2026-12-31",
  select: ({ options }) => `one of ${options.map((option) => JSON.stringify(option)).join(", ")}`,
  checkbox: () => "true or false",
};

function propertyValueArgument(property: PropertyDefinition, given: PropertyValue): PropertyValue {
  if (given === null || given === "") {
    return null;
  }
  const value = propertyValueFromText(property.type, String(given));
  const isAllowed = value !== null && (property.type !== "date" || isRealDate(String(value))) && (property.type !== "select" || property.options.includes(String(value)));
  if (!isAllowed) {
    throw new NoteToolError(`the property ${JSON.stringify(property.name)} takes ${EXPECTED_VALUES[property.type](property)}`);
  }
  return value;
}

export function propertyNamed(properties: PropertyDefinition[], nameOrId: string): PropertyDefinition {
  const found = properties.filter(({ id, name }) => id === nameOrId || name === nameOrId);
  if (found.length > 1) {
    throw new NoteToolError(`${found.length} properties are named ${JSON.stringify(nameOrId)}; use the id (${found.map(({ id }) => id).join(", ")})`);
  }
  if (!found[0]) {
    const names = properties.map(({ name }) => JSON.stringify(name)).join(", ");
    throw new NoteToolError(`there is no property named ${JSON.stringify(nameOrId)} in the notebook${names === "" ? "; it defines no properties (set_notebook_property adds one)" : `; it has ${names}`}`);
  }
  return found[0];
}

export function noteFieldEditOf({ repository, notebookIdArgument, notebookName }: NoteToolContext, note: LiveNote, toolArguments: ToolArguments): NoteFieldEdit {
  const { content } = note;
  const edit: NoteFieldEdit = { changes: {}, propertyValues: [], shown: [] };
  const title = optionalString(toolArguments, "title");
  if (title !== undefined) {
    edit.changes.title = title;
    edit.shown.push({ field: "title", before: content.title, after: title });
  }
  const notebookId = notebookIdArgument(toolArguments);
  if (notebookId !== undefined) {
    edit.changes.notebookId = notebookId;
    edit.shown.push({ field: "notebook", before: notebookName(content.notebookId), after: notebookName(notebookId) });
  }
  const isTemplate = optionalBoolean(toolArguments, "isTemplate");
  if (isTemplate !== undefined) {
    // テンプレートとふつうのメモを切り替えたら、画面と同じく、ピン留めを外す。
    Object.assign(edit.changes, { isTemplate, ...(isTemplate === content.isTemplate ? {} : { pinned: false }) });
    edit.shown.push({ field: "template", before: yesNo(content.isTemplate), after: yesNo(isTemplate) });
  }
  for (const field of ["pinned", "bookmarked"] as const) {
    const value = optionalBoolean(toolArguments, field);
    if (value !== undefined) {
      edit.changes[field] = value;
      edit.shown.push({ field, before: yesNo(content[field]), after: yesNo(value) });
    }
  }
  const dueAt = dueAtArgument(toolArguments);
  if (dueAt !== undefined) {
    edit.changes.dueAt = dueAt;
    edit.shown.push({ field: "dueAt", before: content.dueAt ?? "", after: dueAt ?? "" });
  }
  // 同じ呼び出しでノートブックも移すなら、移した先のノートブックのプロパティに書く。
  const destinationId = notebookId === undefined ? content.notebookId : notebookId;
  const properties = repository.notebooks().find(({ id }) => id === destinationId)?.content.properties ?? [];
  for (const { name, value: given } of (toolArguments.properties ?? []) as Array<{ name: string; value: PropertyValue }>) {
    const property = propertyNamed(properties, name);
    const value = propertyValueArgument(property, given);
    edit.propertyValues.push({ propertyId: property.id, value });
    edit.shown.push({ field: "property", name: property.name, before: String(content.propertyValues[property.id] ?? ""), after: String(value ?? "") });
  }
  return edit;
}

export async function applyNoteFieldEdit({ repository }: NoteToolContext, noteId: string, { changes, propertyValues }: NoteFieldEdit): Promise<void> {
  await repository.updateNote(noteId, changes);
  for (const { propertyId, value } of propertyValues) {
    await repository.setNotePropertyValue(noteId, propertyId, value);
  }
}
