// MCP のツールの結果の JSON Schema（outputSchema）。クライアントは、結果（structuredContent）をこれに照らして確かめる。
// 結果の形を変えたら、ここも直す（ツールの試験は、結果をここの形に照らす。mcpToolFixtures.ts）。

type Schema = Record<string, unknown>;

const TEXT = { type: "string" };
const FLAG = { type: "boolean" };
const COUNT = { type: "integer" };
const NULLABLE_TEXT = { type: ["string", "null"] };
const PROPERTY_VALUE = { type: ["string", "number", "boolean", "null"] };

const listOf = (items: Schema): Schema => ({ type: "array", items });
const resultOf = (always: Record<string, Schema>, sometimes: Record<string, Schema> = {}): Schema =>
  ({ type: "object", properties: { ...always, ...sometimes }, required: Object.keys(always) });

const WARNINGS = { warnings: listOf(TEXT) };
const NEXT_OFFSET = { nextOffset: COUNT };
const DRY_RUN = { dryRun: FLAG };
const BODY_REVISION = { bodyRevision: TEXT };
// 1 件だけを変えたときと、何も変わらなかったときは、まとめて元に戻す記録が無い。
const BULK_CHANGE_ID = { bulkChangeId: NULLABLE_TEXT };
const TEXT_PART = { offset: COUNT, totalCharacters: COUNT, truncated: FLAG, ...NEXT_OFFSET };

const NOTE = {
  noteId: TEXT, title: TEXT, notebookId: NULLABLE_TEXT, pinned: FLAG, bookmarked: FLAG, inTrash: FLAG, isTemplate: FLAG, dueAt: NULLABLE_TEXT,
  properties: listOf(resultOf({ name: TEXT, value: PROPERTY_VALUE })), createdAt: TEXT, updatedAt: TEXT,
};
const NOTEBOOK = { notebookId: TEXT, name: TEXT };
const NOTEBOOK_DETAILS = {
  color: TEXT, icon: TEXT,
  properties: listOf(resultOf({ propertyId: TEXT, name: TEXT, type: TEXT }, { options: listOf(TEXT) })),
  view: resultOf({ layout: TEXT, sortBy: TEXT, sortDirection: TEXT, groupBy: NULLABLE_TEXT }),
};
const ATTACHMENT = { attachmentId: TEXT, fileName: TEXT, mimeType: TEXT, kind: TEXT, byteLength: COUNT };
const SAVED_SEARCH = { savedSearchId: TEXT, name: TEXT, query: TEXT, notebookId: NULLABLE_TEXT, tag: NULLABLE_TEXT };
const NOTE_VERSION = { versionId: TEXT, writtenAt: TEXT, writtenBy: TEXT, reason: TEXT, title: TEXT, characterCount: COUNT };
const BODY_CHANGE = {
  changed: FLAG, changeCount: COUNT, changes: listOf(resultOf({ before: TEXT, after: TEXT })),
  removedAttachments: listOf(resultOf({ attachmentId: TEXT, fileName: TEXT })),
  lostFormatting: listOf(resultOf({ format: TEXT, before: COUNT, after: COUNT })),
  removedBlockIds: listOf(TEXT),
};

const CHANGED_NOTE = resultOf({ ...NOTE, ...WARNINGS });
const CHANGED_NOTES = resultOf({ noteCount: COUNT, notes: listOf(resultOf(NOTE)) }, BULK_CHANGE_ID);
const CHANGED_NOTEBOOK = resultOf({ ...NOTEBOOK, parentNotebookId: NULLABLE_TEXT }, NOTEBOOK_DETAILS);
const REPLACED_TEXT = resultOf({ noteCount: COUNT, replacementCount: COUNT, notes: listOf(resultOf({ noteId: TEXT, title: TEXT, replacementCount: COUNT })), ...WARNINGS }, { ...BULK_CHANGE_ID, ...DRY_RUN });
const editedBody = (more: Record<string, Schema> = {}): Schema => resultOf({ ...NOTE, ...BODY_CHANGE, ...more, ...WARNINGS }, { ...BODY_REVISION, ...DRY_RUN });

// ツールの名前から。read_attachment は画像を返すことがあり、結果の形が 1 つに決まらないので載せない。
export const MCP_TOOL_OUTPUT_SCHEMAS: Readonly<Record<string, Schema>> = {
  search_notes: resultOf({ totalCount: COUNT, notes: listOf(resultOf({ ...NOTE, tags: listOf(TEXT) }, { excerpt: TEXT })) }, NEXT_OFFSET),
  get_note: resultOf({ ...NOTE, attachments: listOf(resultOf({ id: TEXT, fileName: TEXT, mimeType: TEXT, byteLength: COUNT })) }, { markdown: TEXT, text: TEXT, ...TEXT_PART, ...BODY_REVISION }),
  get_note_blocks: resultOf({
    noteId: TEXT, title: TEXT, ...BODY_REVISION, blockCount: COUNT,
    blocks: listOf(resultOf({ blockIndex: COUNT, type: TEXT, markdown: TEXT }, { headingLevel: COUNT, sectionLastBlockIndex: COUNT })),
  }, { nextBlockIndex: COUNT }),
  get_table: resultOf({
    noteId: TEXT, title: TEXT, ...BODY_REVISION, tableIndex: COUNT, tableCount: COUNT, rowCount: COUNT, columnCount: COUNT, rows: listOf(listOf(TEXT)), hasHeaderRow: FLAG, hasHeaderColumn: FLAG,
    columns: listOf(resultOf({ width: { type: ["integer", "null"] }, alignment: NULLABLE_TEXT })),
    mergedCells: listOf(resultOf({ row: COUNT, column: COUNT, rowSpan: COUNT, columnSpan: COUNT })),
    cellColors: listOf(resultOf({ row: COUNT, column: COUNT, color: TEXT })),
  }),
  list_notebooks: resultOf({
    notebooks: listOf(resultOf({ ...NOTEBOOK, noteCount: COUNT, totalNoteCount: COUNT, children: { ...listOf({ type: "object" }), description: "The notebooks inside it, in the same form" } }, NOTEBOOK_DETAILS)),
  }),
  list_tags: resultOf({ tags: listOf(resultOf({ tag: TEXT, count: COUNT })) }),
  list_note_links: resultOf({ totalCount: COUNT, links: listOf(resultOf({ fromNoteId: TEXT, fromTitle: TEXT, toNoteId: TEXT, toTitle: NULLABLE_TEXT, target: TEXT })) }, NEXT_OFFSET),
  list_due_items: resultOf({ totalCount: COUNT, items: listOf(resultOf({ noteId: TEXT, title: TEXT, dueAt: TEXT, status: TEXT }, { task: TEXT })) }),
  list_saved_searches: resultOf({ savedSearches: listOf(resultOf(SAVED_SEARCH)) }),
  create_saved_search: resultOf(SAVED_SEARCH),
  delete_saved_search: resultOf({ deletedSavedSearchId: TEXT }),
  create_note: resultOf(NOTE, { ...BODY_REVISION, ...WARNINGS }),
  update_note: CHANGED_NOTE,
  update_notes: CHANGED_NOTES,
  merge_notes: resultOf({ ...NOTE, ...BULK_CHANGE_ID, ...WARNINGS }),
  move_notes_to_trash: CHANGED_NOTES,
  restore_notes_from_trash: CHANGED_NOTES,
  delete_note_permanently: resultOf({ deletedNoteId: TEXT }),
  create_notebook: CHANGED_NOTEBOOK,
  update_notebook: CHANGED_NOTEBOOK,
  set_notebook_property: CHANGED_NOTEBOOK,
  delete_notebook_property: CHANGED_NOTEBOOK,
  delete_notebook: resultOf({ deletedNotebookId: TEXT }),
  append_to_note: resultOf({ ...NOTE, ...WARNINGS }, BODY_REVISION),
  edit_note_text: editedBody({ replacementCount: COUNT }),
  replace_note_body: editedBody(),
  edit_note_blocks: editedBody(),
  check_tasks: editedBody(),
  edit_table: editedBody({ tableIndex: COUNT, rowCount: COUNT, columnCount: COUNT }),
  list_attachments: resultOf({ totalCount: COUNT, attachments: listOf(resultOf({ ...ATTACHMENT, noteId: TEXT, noteTitle: TEXT })) }, NEXT_OFFSET),
  add_attachment: resultOf({ ...NOTE, ...ATTACHMENT, markdown: TEXT, ...WARNINGS }),
  update_attachment: editedBody({ attachmentId: TEXT, fileName: TEXT }),
  replace_text_in_notes: REPLACED_TEXT,
  rename_tag: REPLACED_TEXT,
  get_note_history: resultOf({ noteId: TEXT }, {
    totalCount: COUNT, versions: listOf(resultOf(NOTE_VERSION)), ...WARNINGS,
    ...NOTE_VERSION, markdown: TEXT, ...TEXT_PART, currentTitle: TEXT, restoring: resultOf(BODY_CHANGE),
  }),
  restore_note_version: CHANGED_NOTE,
  list_bulk_changes: resultOf({ bulkChanges: listOf(resultOf({ ...BULK_CHANGE_ID, tool: TEXT, changedAt: TEXT, changedBy: TEXT, noteCount: COUNT, titles: listOf(TEXT) })) }),
  undo_bulk_change: resultOf({ undoneNoteCount: COUNT, keptNotes: listOf(resultOf({ noteId: TEXT, title: TEXT, changedSince: listOf(TEXT) })) }),
  export_notes: resultOf({
    totalCount: COUNT, files: listOf(resultOf({ noteId: TEXT, path: TEXT, text: TEXT })), attachments: listOf(resultOf({ path: TEXT, attachmentId: TEXT, byteLength: COUNT })),
  }, NEXT_OFFSET),
  create_backup: resultOf({ saved: FLAG, noteCount: COUNT, missingAttachmentCount: COUNT }),
  import_notes: resultOf({ noteCount: COUNT, notes: listOf(resultOf(NOTE)) }),
};
