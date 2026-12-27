// メモを探すツール。条件は全部に当てはまるメモだけを返す（core/notes/noteFilter.ts）。

import { filterNotes, type NoteFilter } from "../../core/notes/noteFilter";
import { NOTE_SORT_ORDERS, type NoteSortOrder, summarizeNote } from "../../core/notes/noteQueries";
import { foldedTagName, parseNoteSearchQuery } from "../../core/notes/noteSearchQuery";
import { searchSnippetOf, type SnippetLength } from "../../core/notes/noteSearchSnippet";
import { ALWAYS_CURRENT, type NoteTool, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { boundedInteger, NULLABLE_ID_SCHEMA, objectSchema, optionalBoolean, optionalString, optionalTime } from "./toolArguments";

const SEARCH_LIMIT = { minimum: 1, maximum: 200, fallback: 30 };
// 結果に付ける本文の抜き書きの長さ。検索の言葉が本文にあれば、その前後。無ければ本文の先頭。
const EXCERPT_AROUND_MATCH: SnippetLength = { before: 60, after: 140 };
const EXCERPT_FROM_START_LENGTH = 200;

const TIME_DESCRIPTION = "a date (2026-12-31, in the user's time zone) or an ISO 8601 time";

function excerptOf(plainText: string, words: string[]): string {
  const snippet = searchSnippetOf(plainText, words, EXCERPT_AROUND_MATCH);
  return snippet ? `${snippet.before}${snippet.match}${snippet.after}` : plainText.slice(0, EXCERPT_FROM_START_LENGTH);
}

export function noteSearchTool({ repository, describeNote, notebookIdArgument, notebookName }: NoteToolContext): NoteTool {
  const filterOf = (toolArguments: ToolArguments): NoteFilter => {
    const query = parseNoteSearchQuery(optionalString(toolArguments, "query") ?? "");
    const tag = optionalString(toolArguments, "tag");
    const inTrash = optionalBoolean(toolArguments, "inTrash") ?? false;
    return {
      query: tag === undefined ? query : { ...query, tags: [...query.tags, foldedTagName(tag)] },
      inTrash,
      // テンプレートは、画面と同じく、ゴミ箱の中のほかでは、頼まれたときだけ出す。
      isTemplate: optionalBoolean(toolArguments, "isTemplate") ?? (inTrash ? undefined : false),
      notebookId: notebookIdArgument(toolArguments),
      includesInnerNotebooks: optionalBoolean(toolArguments, "includeInnerNotebooks") ?? true,
      pinned: optionalBoolean(toolArguments, "pinned"),
      bookmarked: optionalBoolean(toolArguments, "bookmarked"),
      hasAttachments: optionalBoolean(toolArguments, "hasAttachments"),
      updatedAt: { from: optionalTime(toolArguments, "updatedFrom"), until: optionalTime(toolArguments, "updatedUntil") },
      createdAt: { from: optionalTime(toolArguments, "createdFrom"), until: optionalTime(toolArguments, "createdUntil") },
    };
  };
  return {
    name: "search_notes",
    title: "Search notes",
    description: "Finds the notes that match every condition given (all notes when none is given), most recently updated first unless sortOrder says otherwise. Returns ids, titles, tags and a short excerpt around the first match; use get_note for the full text. When more notes match than were returned, nextOffset is the offset for the next page.",
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({
      query: { type: "string", description: 'Words that must all appear in the title or body, separated by spaces. "quoted words" match as one phrase, #tag matches notes with that tag, and notebook:name matches notes in a notebook whose name contains name (or inside it). Upper and lower case are the same' },
      notebookId: { ...NULLABLE_ID_SCHEMA, description: "Only notes in this notebook, or null for notes outside every notebook" },
      includeInnerNotebooks: { type: "boolean", description: "With notebookId, also look in the notebooks inside it (default true)" },
      tag: { type: "string", description: "Only notes with this tag, with or without the #" },
      isTemplate: { type: "boolean", description: "true for only the templates. Without it templates are left out, except in the trash" },
      inTrash: { type: "boolean", description: "true for only the notes in the trash. Without it they are left out" },
      pinned: { type: "boolean" },
      bookmarked: { type: "boolean" },
      hasAttachments: { type: "boolean", description: "Whether the note has images or files" },
      updatedFrom: { type: "string", description: `Updated at or after this: ${TIME_DESCRIPTION}` },
      updatedUntil: { type: "string", description: "Updated before this" },
      createdFrom: { type: "string", description: "Created at or after this" },
      createdUntil: { type: "string", description: "Created before this" },
      sortOrder: { type: "string", enum: NOTE_SORT_ORDERS, description: "updatedAt and createdAt are newest first, title is A to Z (default updatedAt)" },
      offset: { type: "integer", description: "How many matching notes to skip (default 0)" },
      limit: { type: "integer", description: `How many notes to return, ${SEARCH_LIMIT.minimum} to ${SEARCH_LIMIT.maximum} (default ${SEARCH_LIMIT.fallback})` },
    }),
    prepare: async (toolArguments) => {
      const query = optionalString(toolArguments, "query") ?? "";
      const filter = filterOf(toolArguments);
      const sortOrder = (toolArguments.sortOrder as NoteSortOrder | undefined) ?? "updatedAt";
      const offset = boundedInteger(toolArguments, "offset", { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, fallback: 0 });
      const limit = boundedInteger(toolArguments, "limit", SEARCH_LIMIT);
      return {
        preview: {
          kind: "searchNotes",
          query: query === "" ? null : query,
          notebookName: filter.notebookId === undefined ? null : notebookName(filter.notebookId),
          tag: optionalString(toolArguments, "tag") ?? null,
          inTrash: filter.inTrash,
        },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const found = filterNotes(repository.notes().map(summarizeNote), repository.notebooks(), filter, sortOrder);
          const nextOffset = offset + limit;
          return {
            totalCount: found.length,
            notes: found.slice(offset, nextOffset).map(({ note, tags, plainText }) => ({ ...describeNote(note), tags, excerpt: excerptOf(plainText, filter.query.words) })),
            ...(nextOffset < found.length ? { nextOffset } : {}),
          };
        },
      };
    },
  };
}
