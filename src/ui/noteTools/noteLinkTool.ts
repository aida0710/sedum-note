// メモどうしのリンク（本文のメモへのリンクと、ブロックの埋め込み）を一覧にするツール。リンク切れも見つける。

import { type NoteSummary, summarizeNote } from "../../core/notes/noteQueries";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { ALWAYS_CURRENT, type NoteTool } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { boundedInteger, ID_SCHEMA, objectSchema, optionalBoolean } from "./toolArguments";

const LINK_LIMIT = { minimum: 1, maximum: 500, fallback: 100 };

// hidden は、メモはあるが、このクライアントには見せていない。
type LinkTarget = "ok" | "inTrash" | "missing" | "hidden";
const BROKEN_TARGETS: readonly LinkTarget[] = ["inTrash", "missing"];
type NoteLink = { fromNoteId: string; fromTitle: string; toNoteId: string; toTitle: string | null; target: LinkTarget };

export function noteLinkTool({ repository, noteOf, listedTitle }: NoteToolContext): NoteTool {
  const linksFrom = ({ note, linkedNoteIds }: NoteSummary): NoteLink[] => linkedNoteIds.map((toNoteId) => {
    const target = repository.note(toNoteId);
    return {
      fromNoteId: note.id,
      fromTitle: listedTitle(note),
      toNoteId,
      toTitle: target ? listedTitle(target) : null,
      target: target === undefined ? (repository.hidesNote?.(toNoteId) ? "hidden" : "missing") : target.content.trashedAt === null ? "ok" : "inTrash",
    };
  });
  return {
    name: "list_note_links",
    title: "List the links between notes",
    description: "Lists the links from one note to another: with noteId, the links in that note and the links to it (its backlinks); without it, the links in every note. Links in notes in the trash are left out. target tells whether the note a link points to is there (ok), in the trash (inTrash), gone (missing), or not open to you (hidden).",
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({
      noteId: ID_SCHEMA,
      brokenOnly: { type: "boolean", description: "true for only the links to notes that are gone (missing) or in the trash (inTrash)" },
      offset: { type: "integer", description: "How many links to skip (default 0)" },
      limit: { type: "integer", description: `How many to return, ${LINK_LIMIT.minimum} to ${LINK_LIMIT.maximum} (default ${LINK_LIMIT.fallback})` },
    }),
    prepare: async (toolArguments) => {
      const note = toolArguments.noteId === undefined ? null : noteOf(toolArguments);
      const brokenOnly = optionalBoolean(toolArguments, "brokenOnly") ?? false;
      const offset = boundedInteger(toolArguments, "offset", { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, fallback: 0 });
      const nextOffset = offset + boundedInteger(toolArguments, "limit", LINK_LIMIT);
      return {
        preview: note === null ? { kind: "listNoteLinks", brokenOnly } : { kind: "readNoteLinks", noteId: note.id, title: titleOrFirstLine(note) },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const links = repository.notes()
            .filter(({ id, content }) => content.trashedAt === null || id === note?.id)
            .flatMap((source) => linksFrom(summarizeNote(source)))
            .filter((link) => (note === null || link.fromNoteId === note.id || link.toNoteId === note.id) && (!brokenOnly || BROKEN_TARGETS.includes(link.target)));
          return { totalCount: links.length, links: links.slice(offset, nextOffset), ...(nextOffset < links.length ? { nextOffset } : {}) };
        },
      };
    },
  };
}
