// ツールが共通に使う、リポジトリの上の部品（メモ・ノートブックを ID で引く、メモを結果の形にする、本文と Markdown の読み書きの文脈）。

import type { LiveNote, LiveNotebook } from "../../core/notes/noteRecords";
import { propertiesOfNote, type PropertyValue } from "../../core/notes/noteProperties";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { bodyToMarkdown } from "../markdown/markdownDocument";
import { markdownExportContextOf, markdownImportContextOf } from "../markdown/repositoryMarkdownContext";
import { NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolRepository } from "./noteToolRepository";
import { translate } from "../i18n/translate";
import { optionalString, requiredString } from "./toolArguments";

const NOTE_IN_TRASH_WARNING = "this note is in the trash, so the user does not see it in the app until restore_notes_from_trash brings it back";

export function createNoteToolContext(repository: NoteToolRepository, { includesExcerpts }: { includesExcerpts: boolean }) {
  const exportContext = markdownExportContextOf(repository);
  const noteOf = (toolArguments: ToolArguments, name = "noteId"): LiveNote => {
    const note = repository.note(requiredString(toolArguments, name));
    if (!note) {
      throw new NoteToolError("there is no note with that id");
    }
    return note;
  };
  const notebookOf = (toolArguments: ToolArguments, name = "notebookId"): LiveNotebook => {
    const notebook = repository.notebooks().find((candidate) => candidate.id === requiredString(toolArguments, name));
    if (!notebook) {
      throw new NoteToolError("there is no notebook with that id");
    }
    return notebook;
  };
  // 引数の、メモを入れるノートブック（notebookId）。null は「未指定」（どのノートブックにも入れない）、渡されていなければ undefined。
  // 無い ID なら NoteToolError。
  const notebookIdArgument = (toolArguments: ToolArguments): string | null | undefined => {
    if (toolArguments.notebookId === null) {
      return null;
    }
    const notebookId = optionalString(toolArguments, "notebookId");
    if (notebookId !== undefined && !repository.notebooks().some((notebook) => notebook.id === notebookId)) {
      throw new NoteToolError(`there is no notebook with the id ${notebookId}`);
    }
    return notebookId;
  };
  // 承認のカードに出す、ノートブックの名前。null は「未指定」。
  const notebookName = (notebookId: string | null): string => notebookId === null
    ? translate("sidebar.unassigned")
    : repository.notebooks().find((notebook) => notebook.id === notebookId)?.content.name ?? notebookId;
  // 付けてあるプロパティの値。定義の消えたプロパティの値は、画面と同じく出さない。
  const setPropertyValues = (note: LiveNote): Array<{ name: string; value: PropertyValue }> => {
    const { propertyValues } = note.content;
    return Object.keys(propertyValues).length === 0
      ? []
      : propertiesOfNote(note, repository.notebooks()).flatMap(({ id, name }) => (propertyValues[id] === undefined || propertyValues[id] === null ? [] : [{ name, value: propertyValues[id] }]));
  };
  const describeNote = (note: LiveNote) => ({
    noteId: note.id,
    title: note.content.title,
    notebookId: note.content.notebookId,
    pinned: note.content.pinned,
    bookmarked: note.content.bookmarked,
    inTrash: note.content.trashedAt !== null,
    isTemplate: note.content.isTemplate,
    dueAt: note.content.dueAt,
    properties: setPropertyValues(note),
    createdAt: note.content.createdAt,
    updatedAt: note.updatedAt,
  });
  // 選んでいない色とアイコンや、プロパティの無いノートブックの表示の設定は、並べても使わないので入れない。
  const describeNotebook = ({ id, content }: LiveNotebook) => ({
    notebookId: id,
    name: content.name,
    parentNotebookId: content.parentId,
    ...(content.colorName === null ? {} : { color: content.colorName }),
    ...(content.iconName === null ? {} : { icon: content.iconName }),
    ...(content.properties.length === 0 ? {} : {
      properties: content.properties.map(({ id: propertyId, name, type, options }) => ({ propertyId, name, type, ...(type === "select" ? { options } : {}) })),
      view: content.databaseView,
    }),
  });
  // 変えたあとのメモ（無ければ変える前のもの）を、結果の形にする。
  const describeNoteAfterChange = (note: LiveNote) => describeNote(repository.note(note.id) ?? note);
  // ゴミ箱のメモも変えられるが、利用者からは見えない所なので、AI に知らせる。
  const trashWarnings = (note: LiveNote): string[] => (repository.note(note.id)?.content.trashedAt ? [NOTE_IN_TRASH_WARNING] : []);
  return {
    repository,
    includesExcerpts,
    // 結果の一覧に出す、メモの名前。題が無ければ本文の 1 行目（本文の抜き書きを見せないときは、題だけ）。
    listedTitle: (note: LiveNote): string => (includesExcerpts ? titleOrFirstLine(note) : note.content.title),
    noteOf,
    notebookOf,
    notebookIdArgument,
    notebookName,
    describeNote,
    describeNotebook,
    describeNoteAfterChange,
    trashWarnings,
    markdownOf: (note: LiveNote) => bodyToMarkdown(note.body, exportContext),
    exportContext,
    importContext: markdownImportContextOf(repository),
  };
}

export type NoteToolContext = ReturnType<typeof createNoteToolContext>;
