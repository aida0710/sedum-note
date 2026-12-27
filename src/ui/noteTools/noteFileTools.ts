// メモをファイル（Markdown など）の形で取り出すツールと、Markdown のファイルをメモにするツール。
// パソコンのファイルには触らず、中身だけを受け渡す。置き場所と保存は、呼び出した側に任せる。

import { filterNotes } from "../../core/notes/noteFilter";
import { summarizeNote } from "../../core/notes/noteQueries";
import type { LiveNote } from "../../core/notes/noteRecords";
import { parseNoteSearchQuery } from "../../core/notes/noteSearchQuery";
import { languageInUse } from "../i18n/languageInUse";
import { translate } from "../i18n/translate";
import { UserFacingError } from "../i18n/userFacingError";
import { expandedSourcesOf, importMarkdownNotes, type ImportSourceFile } from "../markdown/markdownImport";
import { createNoteFileLayout, NOTE_FILE_FORMATS, type NoteFileFormat } from "../markdown/noteFileExport";
import { FILE_BASE64_SCHEMA, FILE_TEXT_SCHEMA, fileBytesOf } from "./fileContents";
import { MAX_LISTED_NOTES, NOTE_IDS_SCHEMA, noteListPreview, notesWithIds } from "./noteLists";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { boundedInteger, ID_SCHEMA, objectSchema } from "./toolArguments";

const EXPORT_LIMIT = { minimum: 1, maximum: 200, fallback: 50 };

type GivenFile = { path: string; text?: string; base64?: string };

export function noteFileTools(context: NoteToolContext): NoteTool[] {
  const { repository, notebookIdArgument, describeNote } = context;
  const notesToExport = (toolArguments: ToolArguments): LiveNote[] => {
    if (toolArguments.noteIds !== undefined) {
      return notesWithIds(context, toolArguments.noteIds as string[]);
    }
    return filterNotes(repository.notes().map(summarizeNote), repository.notebooks(), {
      query: parseNoteSearchQuery(""), inTrash: false, isTemplate: false, notebookId: notebookIdArgument(toolArguments), includesInnerNotebooks: true,
    }, "createdAtOldestFirst").map(({ note }) => note);
  };
  // 読み込めないファイル（大きすぎる zip など）の理由は、画面の言葉のまま返す。
  const importSources = async (files: ImportSourceFile[]) => {
    try {
      return await importMarkdownNotes(repository, files.flatMap(expandedSourcesOf));
    } catch (error) {
      throw error instanceof UserFacingError ? new NoteToolError(error.message) : error;
    }
  };
  return [
    {
      name: "export_notes",
      title: "Export notes as files",
      description: "Returns notes as files to save: the path and contents of each file, with a folder for each notebook. Attachments are listed with the path the files refer to them by; get their bytes with read_attachment and format \"base64\". Nothing is written to the user's computer. When more notes match than were returned, nextOffset is the offset for the next page.",
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({
        noteIds: { ...NOTE_IDS_SCHEMA, description: "Only these notes" },
        notebookId: { ...ID_SCHEMA, description: "Only notes in this notebook or in the notebooks inside it. Without this and noteIds, every note except templates and those in the trash" },
        format: { type: "string", enum: NOTE_FILE_FORMATS, description: "markdown by default. text leaves attachments out" },
        offset: { type: "integer", description: "How many notes to skip (default 0)" },
        limit: { type: "integer", description: `How many notes to return, ${EXPORT_LIMIT.minimum} to ${EXPORT_LIMIT.maximum} (default ${EXPORT_LIMIT.fallback})` },
      }),
      prepare: async (toolArguments) => {
        const notes = notesToExport(toolArguments);
        const offset = boundedInteger(toolArguments, "offset", { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, fallback: 0 });
        const nextOffset = offset + boundedInteger(toolArguments, "limit", EXPORT_LIMIT);
        return {
          preview: { kind: "exportNotes", ...noteListPreview(notes) },
          isCurrent: ALWAYS_CURRENT,
          run: async () => {
            const layOut = createNoteFileLayout({
              repository, format: (toolArguments.format as NoteFileFormat | undefined) ?? "markdown", language: languageInUse(), untitledName: translate("sidebar.untitled"),
            });
            // 前のページまでのメモも置き場所を決め直し、ページをまたいでも名前が重ならないようにする。
            const files = notes.slice(0, nextOffset).map((note) => ({ noteId: note.id, ...layOut(note) })).slice(offset);
            return {
              totalCount: notes.length,
              files: files.map(({ attachments: _, ...file }) => file),
              attachments: files.flatMap(({ attachments }) => attachments.map(({ path, attachment }) => ({ path, attachmentId: attachment.id, byteLength: attachment.byteLength }))),
              ...(nextOffset < notes.length ? { nextOffset } : {}),
            };
          },
        };
      },
    },
    {
      name: "import_notes",
      title: "Import Markdown files as notes",
      description: "Makes a note of each Markdown file given. Folders in the paths become notebooks, images and files that the Markdown refers to by relative path become attachments when they are given too, and links between the files keep working. A zip is unpacked.",
      category: "edit",
      destructiveHint: false,
      inputSchema: objectSchema({
        files: {
          type: "array",
          items: objectSchema({ path: { type: "string", description: "The file name with its folders, such as Work/Plan.md" }, text: FILE_TEXT_SCHEMA, base64: FILE_BASE64_SCHEMA }, ["path"]),
        },
      }, ["files"]),
      prepare: async (toolArguments) => {
        const files = toolArguments.files as GivenFile[];
        const sources = files.map((file) => ({ path: file.path, bytes: fileBytesOf(file) }));
        return {
          preview: { kind: "importNotes", fileNames: files.map(({ path }) => path) },
          isCurrent: ALWAYS_CURRENT,
          run: async () => {
            const { noteIds } = await importSources(sources);
            return { noteCount: noteIds.length, notes: noteIds.slice(0, MAX_LISTED_NOTES).map((noteId) => describeNote(repository.note(noteId)!)) };
          },
        };
      },
    },
  ];
}
