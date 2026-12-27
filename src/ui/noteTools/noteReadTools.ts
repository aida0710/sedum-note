// 読むだけのツール（メモを読む、ノートブックとタグの一覧。探すのは noteSearchTool.ts）。

import { buildNotebookTree, countTags, summarizeNote } from "../../core/notes/noteQueries";
import { bodyPlainText } from "../../core/notes/bodyText";
import type { LiveNote } from "../../core/notes/noteRecords";
import { bodyRevisionOf } from "./bodyRevision";
import { ATTACHMENT_HREF_PREFIX } from "../markdown/markdownDocument";
import { noteSearchTool } from "./noteSearchTool";
import { ALWAYS_CURRENT, type NoteTool } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { type TextRange, textPartOf, textRangeArgument } from "./textPart";
import { NOTE_ID_PROPERTY, objectSchema } from "./toolArguments";
import { titleOrFirstLine } from "../../core/notes/noteTitles";

const BODY_FORMATS = ["markdown", "text"] as const;
type BodyFormat = (typeof BODY_FORMATS)[number];

export function noteReadTools(context: NoteToolContext): NoteTool[] {
  const { repository, noteOf, describeNote, describeNotebook, markdownOf } = context;
  const bodyOf = (note: LiveNote, format: BodyFormat, range: TextRange) => {
    const { part, ...rest } = textPartOf(format === "text" ? bodyPlainText(note.body) : markdownOf(note), range);
    const isWhole = rest.totalCharacters === undefined;
    return { [format]: part, ...rest, ...(format === "markdown" && isWhole ? { bodyRevision: bodyRevisionOf(note.body) } : {}) };
  };
  return [
    noteSearchTool(context),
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
        const range = textRangeArgument(toolArguments);
        return {
          preview: { kind: "readNote", noteId: note.id, title: titleOrFirstLine(note) },
          isCurrent: ALWAYS_CURRENT,
          run: async () => ({ ...describeNote(note), ...bodyOf(note, toolArguments.format === "text" ? "text" : "markdown", range), attachments: note.content.attachments }),
        };
      },
    },
    {
      name: "list_notebooks",
      title: "List notebooks",
      description: "Returns the notebooks as a tree, with the properties each one defines for its notes. noteCount is how many notes are directly in a notebook, totalNoteCount also counts the notebooks inside it. Templates and notes in the trash are not counted, as in search_notes.",
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({}),
      prepare: async () => ({
        preview: { kind: "listNotebooks" },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const notes = repository.notes().filter((note) => note.content.trashedAt === null && !note.content.isTemplate);
          type DescribedNotebook = Omit<ReturnType<typeof describeNotebook>, "parentNotebookId"> & { noteCount: number; totalNoteCount: number; children: DescribedNotebook[] };
          const describe = (nodes: ReturnType<typeof buildNotebookTree>): DescribedNotebook[] => nodes.map((node) => {
            const children = describe(node.children);
            const noteCount = notes.filter((note) => note.content.notebookId === node.notebook.id).length;
            const totalNoteCount = children.reduce((total, child) => total + child.totalNoteCount, noteCount);
            // 親は木の形で分かる。
            const { parentNotebookId: _, ...described } = describeNotebook(node.notebook);
            return { ...described, noteCount, totalNoteCount, children };
          });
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
