// メモの履歴を見る（版の一覧、1 つの版の中身と、今の本文との差）ツールと、履歴の版に戻すツール。

import type { LiveNote } from "../../core/notes/noteRecords";
import type { NoteVersion } from "../../core/notes/noteVersions";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { bodyToMarkdown } from "../markdown/markdownDocument";
import { describeBodyChange } from "./bodyChangeReport";
import { bodyJsonOf } from "./documentJson";
import { bodyChangeTo } from "./noteBodyChange";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { textPartOf, type TextRange, textRangeArgument } from "./textPart";
import { ID_SCHEMA, NOTE_ID_PROPERTY, objectSchema, requiredString } from "./toolArguments";

// 一覧に並べる版の数の上限。1 件のメモの版は 200 まで残る（core/notes/versionRetention.ts）。
const MAX_LISTED_VERSIONS = 100;

const VERSION_ID_SCHEMA = { ...ID_SCHEMA, description: "The id of a version, from get_note_history" };

const describeVersion = ({ id, updatedAt, reason, changedBy, title, plainText }: NoteVersion) => ({
  versionId: id, writtenAt: updatedAt, writtenBy: changedBy ?? "user", reason, title, characterCount: plainText.length,
});

export function noteHistoryTools({ repository, noteOf, exportContext, describeNoteAfterChange, trashWarnings }: NoteToolContext): NoteTool[] {
  // ほかのデバイスが残した版も、同期先から取ってくる。取れなければ、手元にある版だけを返す。
  const versionsOf = async (note: LiveNote): Promise<{ versions: NoteVersion[]; warnings: string[] }> => {
    await repository.flush();
    const isDownloaded = await repository.downloadNoteVersions(note.id).then(() => true, () => false);
    return {
      versions: await repository.noteVersions(note.id),
      warnings: isDownloaded ? [] : ["the versions kept by other devices could not be fetched, so some may be missing"],
    };
  };
  const versionOf = async (note: LiveNote, toolArguments: ToolArguments): Promise<NoteVersion> => {
    const versionId = requiredString(toolArguments, "versionId");
    const version = (await versionsOf(note)).versions.find(({ id }) => id === versionId);
    if (!version) {
      throw new NoteToolError("this note has no version with that id; get_note_history lists them");
    }
    return version;
  };
  // その版に戻すと変わる所。
  const restoringChange = (note: LiveNote, version: NoteVersion) => repository.readNoteVersionBody({ noteId: note.id, versionId: version.id },
    (body) => bodyChangeTo({ body: note.body, newDocument: bodyJsonOf(body), exportContext }));
  const readVersion = async (note: LiveNote, version: NoteVersion, range: TextRange) => {
    const markdown = await repository.readNoteVersionBody({ noteId: note.id, versionId: version.id }, (body) => bodyToMarkdown(body, exportContext));
    const { part, ...rest } = textPartOf(markdown, range);
    const { warnings: _, ...restoring } = describeBodyChange(await restoringChange(note, version));
    return { noteId: note.id, ...describeVersion(version), markdown: part, ...rest, currentTitle: note.content.title, restoring };
  };
  return [
    {
      name: "get_note_history",
      title: "See the history of a note",
      description: `Lists the versions kept of a note, newest first (the newest ${MAX_LISTED_VERSIONS}). With versionId, returns the body of that version as Markdown, and in restoring what restore_note_version would change in the current body (before is the current text, after is the text of the version).`,
      category: "read",
      destructiveHint: false,
      inputSchema: objectSchema({
        ...NOTE_ID_PROPERTY,
        versionId: { ...ID_SCHEMA, description: "The version to read" },
        offset: { type: "integer", description: "With versionId, where to start reading the body, in characters (default 0)" },
        maxCharacters: { type: "integer", description: "With versionId, the most characters of the body to return (default: the whole body)" },
      }, ["noteId"]),
      prepare: async (toolArguments) => {
        const note = noteOf(toolArguments);
        const version = toolArguments.versionId === undefined ? null : await versionOf(note, toolArguments);
        return {
          preview: { kind: "readNoteHistory", noteId: note.id, title: titleOrFirstLine(note) },
          isCurrent: ALWAYS_CURRENT,
          run: async () => {
            if (version !== null) {
              return readVersion(note, version, textRangeArgument(toolArguments));
            }
            const { versions, warnings } = await versionsOf(note);
            return { noteId: note.id, totalCount: versions.length, versions: versions.slice(0, MAX_LISTED_VERSIONS).map(describeVersion), warnings };
          },
        };
      },
    },
    {
      name: "restore_note_version",
      title: "Restore a version of a note",
      description: "Puts the title and body of a note back to a version from its history. The state before restoring is kept in the history too.",
      category: "edit",
      destructiveHint: false,
      inputSchema: objectSchema({ ...NOTE_ID_PROPERTY, versionId: VERSION_ID_SCHEMA }, ["noteId", "versionId"]),
      prepare: async (toolArguments) => {
        const note = noteOf(toolArguments);
        const version = await versionOf(note, toolArguments);
        const bodyChange = await restoringChange(note, version);
        return {
          ...(bodyChange.hunks.length === 0 ? {} : { bodyChange }),
          preview: { kind: "restoreNoteVersion", noteId: note.id, title: titleOrFirstLine(note), writtenAt: version.updatedAt },
          isCurrent: ALWAYS_CURRENT,
          run: async () => {
            await repository.restoreNoteToVersion({ noteId: note.id, versionId: version.id });
            return { ...describeNoteAfterChange(note), warnings: trashWarnings(note) };
          },
        };
      },
    },
  ];
}
