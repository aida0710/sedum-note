// 読むだけのツール（メモを探す・読む、ノートブックとタグの一覧）。

import { buildNotebookTree, countTags, notebookNamesLookup, selectNotes, summarizeNote, type NoteView } from "../../core/notes/noteQueries";
import { bodyPlainText } from "../../core/notes/bodyText";
import type { LiveNote } from "../../core/notes/noteRecords";
import { bodyRevisionOf } from "./bodyRevision";
import { ATTACHMENT_HREF_PREFIX } from "../markdown/markdownDocument";
import { ALWAYS_CURRENT, type NoteTool } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { boundedInteger, ID_SCHEMA, NOTE_ID_PROPERTY, objectSchema, optionalBoolean, optionalString } from "./toolArguments";
import { titleOrFirstLine } from "../../core/notes/noteTitles";

// 検索の結果に付ける本文の抜き書きの長さ（文字数）。
const SNIPPET_LENGTH = 200;
const SEARCH_LIMIT = { minimum: 1, maximum: 200, fallback: 30 };

const BODY_FORMATS = ["markdown", "text"] as const;
type BodyFormat = (typeof BODY_FORMATS)[number];

export function noteReadTools(context: NoteToolContext): NoteTool[] {
  const { repository, noteOf, describeNote, markdownOf, notebookName } = context;
  const bodyOf = (note: LiveNote, format: BodyFormat, range: BodyRange) => {
    const { part, ...rest } = bodyPartOf(format === "text" ? bodyPlainText(note.body) : markdownOf(note), range);
    const isWhole = rest.totalCharacters === undefined;
    return { [format]: part, ...rest, ...(format === "markdown" && isWhole ? { bodyRevision: bodyRevisionOf(note.body) } : {}) };
  };
  return [
    {
      name: "search_notes",
      title: "Search notes",
      description: "Lists notes, newest first. Filters by words in the title or body, by notebook, by tag, or lists the trash. Returns ids, titles and a short excerpt; use get_note for the full text.",
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({
        query: { type: "string", description: "Words that must all appear in the title or body. Omit to list everything." },
        notebookId: { ...ID_SCHEMA, description: "Only notes in this notebook" },
        tag: { type: "string", description: "Only notes with this #tag (without the #)" },
        inTrash: { type: "boolean", description: "List the notes in the trash instead" },
        limit: { type: "integer", description: `How many notes to return, ${SEARCH_LIMIT.minimum} to ${SEARCH_LIMIT.maximum} (default ${SEARCH_LIMIT.fallback})` },
      }),
      prepare: async (toolArguments) => {
        const query = optionalString(toolArguments, "query") ?? "";
        const notebookId = optionalString(toolArguments, "notebookId");
        const tag = optionalString(toolArguments, "tag");
        const inTrash = optionalBoolean(toolArguments, "inTrash") ?? false;
        const limit = boundedInteger(toolArguments, "limit", SEARCH_LIMIT);
        const view: NoteView = inTrash ? { kind: "trash" }
          : notebookId !== undefined ? { kind: "notebook", notebookId }
          : tag !== undefined ? { kind: "tag", tag }
          : { kind: "all" };
        return {
          preview: { kind: "searchNotes", query: query === "" ? null : query, notebookName: notebookId === undefined ? null : notebookName(notebookId), tag: tag ?? null, inTrash },
          isCurrent: ALWAYS_CURRENT,
          run: async () => {
            const found = selectNotes(repository.notes().map(summarizeNote), { view, searchText: query, notebookNamesOf: notebookNamesLookup(repository.notebooks()) });
            return {
              totalCount: found.length,
              notes: found.slice(0, limit).map((summary) => ({ ...describeNote(summary.note), tags: summary.tags, excerpt: summary.plainText.slice(0, SNIPPET_LENGTH) })),
            };
          },
        };
      },
    },
    {
      name: "get_note",
      title: "Read a note",
      description: `Returns a note with its body as Markdown. Attachments appear as links to ${ATTACHMENT_HREF_PREFIX}<id> (an image can carry its layout, as in ?width=320&align=left); keep those links unchanged when writing the body back so the attachments stay in the note. In the Markdown a backslash before a symbol, and &amp; &lt; &gt;, are escapes, not part of the text; to quote a password, a file name or code exactly, read it with format "text". bodyRevision identifies the body you read, and the tools that rewrite the body need it; it comes only with the whole Markdown body. A long body can come back in parts: when truncated is true, call again with offset set to nextOffset.`,
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({
        ...NOTE_ID_PROPERTY,
        format: { type: "string", enum: BODY_FORMATS, description: "markdown (default), or text: the characters exactly as the user sees them, without formatting or links" },
        offset: { type: "integer", description: "Where to start reading the body, in characters (default 0)" },
        maxCharacters: { type: "integer", description: "The most characters of the body to return (default: the whole body)" },
      }, ["noteId"]),
      prepare: async (toolArguments) => {
        const note = noteOf(toolArguments);
        const offset = boundedInteger(toolArguments, "offset", { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, fallback: 0 });
        const maxCharacters = boundedInteger(toolArguments, "maxCharacters", { minimum: 1, maximum: Number.MAX_SAFE_INTEGER, fallback: Number.MAX_SAFE_INTEGER });
        return {
          preview: { kind: "readNote", noteId: note.id, title: titleOrFirstLine(note) },
          isCurrent: ALWAYS_CURRENT,
          run: async () => ({ ...describeNote(note), ...bodyOf(note, toolArguments.format === "text" ? "text" : "markdown", { offset, maxCharacters }), attachments: note.content.attachments }),
        };
      },
    },
    {
      name: "list_notebooks",
      title: "List notebooks",
      description: "Returns the notebooks as a tree, with how many notes each one holds.",
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({}),
      prepare: async () => ({
        preview: { kind: "listNotebooks" },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const notes = repository.notes().filter((note) => note.content.trashedAt === null);
          type DescribedNotebook = { notebookId: string; name: string; noteCount: number; children: DescribedNotebook[] };
          const describe = (nodes: ReturnType<typeof buildNotebookTree>): DescribedNotebook[] => nodes.map((node) => ({
            notebookId: node.notebook.id,
            name: node.notebook.content.name,
            noteCount: notes.filter((note) => note.content.notebookId === node.notebook.id).length,
            children: describe(node.children),
          }));
          return { notebooks: describe(buildNotebookTree(repository.notebooks())) };
        },
      }),
    },
    {
      name: "list_tags",
      title: "List tags",
      description: "Returns the #tags used in note bodies, with how many notes use each.",
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({}),
      prepare: async () => ({
        preview: { kind: "listTags" },
        isCurrent: ALWAYS_CURRENT,
        run: async () => ({ tags: countTags(repository.notes().map(summarizeNote)) }),
      }),
    },
  ];
}

type BodyRange = { offset: number; maxCharacters: number };
type BodyPart = { part: string; offset?: number; totalCharacters?: number; truncated?: boolean; nextOffset?: number };

// 本文のうち、offset から maxCharacters 字まで。全体を返すときは part だけ。一部だけを返すときは、全体の長さと、続きがあれば次に
// 読む位置を添える。
function bodyPartOf(bodyText: string, { offset, maxCharacters }: BodyRange): BodyPart {
  const part = bodyText.slice(offset, offset + maxCharacters);
  const nextOffset = offset + part.length;
  if (offset === 0 && nextOffset >= bodyText.length) {
    return { part };
  }
  const truncated = nextOffset < bodyText.length;
  return { part, offset, totalCharacters: bodyText.length, truncated, ...(truncated ? { nextOffset } : {}) };
}
