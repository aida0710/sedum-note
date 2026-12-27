// Markdown のファイルをメモとして取り込む。zip は中身を広げて、フォルダをノートブックにする。
// Markdown から相対パスで指している画像とファイルは、一緒に渡されたものがあれば添付にする。

import { unzipSync } from "fflate";
import { newRandomId } from "../../core/crypto/randomId";
import type { NoteRepository } from "../../core/notes/noteRepository";
import type { ReportProgress } from "../../core/progress/taskProgress";
import { MAX_ATTACHMENT_BYTES } from "../editor/attachFiles";
import { translate } from "../i18n/translate";
import { decodeImportedText } from "./importedTextEncoding";
import { UserFacingError } from "../i18n/userFacingError";
import { formatByteSize } from "../shared/formatByteSize";
import { type NoteFrontMatter, splitFrontMatter } from "./frontMatter";
import { type ImportedAttachment, writeMarkdownToBody } from "./markdownDocument";
import { resolveRelativePath } from "./markdownFileNames";
import { mimeTypeOfFileName } from "./mimeTypeOfFileName";
import { propertyValueFromText } from "../../core/notes/noteProperties";

// zip を広げた大きさの上限。全部をメモリに載せるので、小さな zip が巨大に広がるものを断る。
const MAX_UNZIPPED_BYTES = 500 * 1024 * 1024;
const MARKDOWN_FILE_PATTERN = /\.(md|markdown)$/i;

export type ImportSourceFile = { path: string; bytes: Uint8Array };

// 選ばれたファイルを、取り込む材料の一覧にする。zip は中のファイルに広げる。
export async function readImportSources(files: File[]): Promise<ImportSourceFile[]> {
  const sources: ImportSourceFile[] = [];
  for (const file of files) {
    sources.push(...expandedSourcesOf({ path: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }));
  }
  return sources;
}

// zip なら中のファイルに広げ、ほかのファイルはそのまま返す。
export function expandedSourcesOf(file: ImportSourceFile): ImportSourceFile[] {
  return isZip(file.bytes) ? unzipSources(file.bytes) : [file];
}

// zip のファイルの先頭の 4 バイト（PK\x03\x04）。名前の拡張子ではなく中身で見分ける。
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];

function isZip(bytes: Uint8Array): boolean {
  return ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

function unzipSources(zip: Uint8Array): ImportSourceFile[] {
  let unzippedBytes = 0;
  const entries = unzipSync(zip, {
    filter: (entry) => {
      unzippedBytes += entry.originalSize;
      if (unzippedBytes > MAX_UNZIPPED_BYTES) {
        throw new UserFacingError(translate("error.importTooLarge", { limit: formatByteSize(MAX_UNZIPPED_BYTES) }));
      }
      return !isIgnoredPath(entry.name);
    },
  });
  return Object.entries(entries).filter(([path]) => !path.endsWith("/")).map(([path, bytes]) => ({ path, bytes }));
}

// macOS が zip に足す、ファイルの付属情報。
function isIgnoredPath(path: string): boolean {
  return path.startsWith("__MACOSX/") || (path.split("/").pop() ?? "").startsWith("._");
}

// パスの区切りの間にあっても、フォルダの名前ではないもの（先頭の「/」の前の空、今の場所、1 つ上）。
const NON_FOLDER_SEGMENTS = ["", ".", ".."];

type ImportTargetRepository = Pick<NoteRepository,
  "notebooks" | "note" | "createNotebook" | "createNote" | "removeNotePermanently" | "saveNotebookProperty" | "setNotePropertyValue" | "storeAttachment" | "holdChangeNotifications" | "flush"
>;

// reportProgress には、取り込んだメモの数を 1 件ごとに渡す。作ったメモの ID を返す。
export async function importMarkdownNotes(repository: ImportTargetRepository, sources: ImportSourceFile[], reportProgress?: ReportProgress): Promise<{ noteIds: string[] }> {
  const markdownSources = sources.filter((source) => MARKDOWN_FILE_PATTERN.test(source.path));
  if (markdownSources.length === 0) {
    throw new UserFacingError(translate("settings.markdownNothingToImport"));
  }
  const plannedNotes = markdownSources.map(planNote);
  const importer = new MarkdownNoteImporter({ repository, sources, plannedNotes });
  // 画面には、取り込み終えてから 1 回だけ知らせる（1 件ごとに知らせると、件数の 2 乗の時間がかかる）。
  await repository.holdChangeNotifications(async () => {
    for (const [index, plannedNote] of plannedNotes.entries()) {
      reportProgress?.({ done: index, total: plannedNotes.length });
      await importer.importNote(plannedNote);
    }
    await repository.flush();
  });
  reportProgress?.({ done: markdownSources.length, total: markdownSources.length });
  return { noteIds: plannedNotes.map(({ noteId }) => noteId) };
}

// 取り込む 1 件。本文より先に全部のメモの ID を決めておくと、互いに指し合うリンクも、作る順番に関わらずつなげる。
type PlannedNote = { source: ImportSourceFile; frontMatter: NoteFrontMatter; markdown: string; noteId: string };

function planNote(source: ImportSourceFile): PlannedNote {
  return { source, ...splitFrontMatter(decodeImportedText(source.bytes)), noteId: newRandomId() };
}

// ファイルに書いてあったメモの ID から、作るメモの ID への対応。写したファイルのように同じ ID が 2 つあれば、先のファイルを指す。
function importedNoteIdsOf(plannedNotes: PlannedNote[]): Map<string, string> {
  const importedNoteIds = new Map<string, string>();
  for (const { frontMatter, noteId } of plannedNotes) {
    if (frontMatter.noteId !== undefined && !importedNoteIds.has(frontMatter.noteId)) {
      importedNoteIds.set(frontMatter.noteId, noteId);
    }
  }
  return importedNoteIds;
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_AND_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

// 先頭の項目に書いてあった作成日時を、保存する形にする。日時として読めなければ undefined。
// 日付だけなら、このデバイスの時刻でその日の始まりにする（Date は日付だけの文字を UTC の日付として読み、前の日になることがある）。
function createdAtFromText(writtenDate: string | undefined): string | undefined {
  if (writtenDate === undefined || !(DATE_ONLY_PATTERN.test(writtenDate) || DATE_AND_TIME_PATTERN.test(writtenDate))) {
    return undefined;
  }
  const date = new Date(DATE_ONLY_PATTERN.test(writtenDate) ? `${writtenDate}T00:00` : writtenDate);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

type MarkdownNoteImporterInput = { repository: ImportTargetRepository; sources: ImportSourceFile[]; plannedNotes: PlannedNote[] };

// 1 件の Markdown をメモにする。同じ取り込みの中で、ノートブックと添付を使い回す。
class MarkdownNoteImporter {
  readonly #repository: ImportTargetRepository;
  readonly #sourcesByPath: Map<string, ImportSourceFile>;
  readonly #storedAttachments = new Map<string, ImportedAttachment>();
  readonly #notebooks: NotebooksByPath;
  readonly #plannedNoteIds: ReadonlySet<string>;
  readonly #importedNoteIds: ReadonlyMap<string, string>;

  constructor({ repository, sources, plannedNotes }: MarkdownNoteImporterInput) {
    this.#repository = repository;
    this.#sourcesByPath = new Map(sources.map((source) => [source.path.toLowerCase(), source]));
    this.#notebooks = new NotebooksByPath(repository);
    this.#plannedNoteIds = new Set(plannedNotes.map(({ noteId }) => noteId));
    this.#importedNoteIds = importedNoteIdsOf(plannedNotes);
  }

  async importNote({ source, frontMatter, markdown, noteId: plannedNoteId }: PlannedNote): Promise<void> {
    const repository = this.#repository;
    const segments = source.path.split("/");
    const fileName = segments.pop() ?? source.path;
    // zip の中のパスが「/」で始まる・「..」を含むときに、名前が空や「..」のノートブックを作らない。
    const notebookId = await this.#notebooks.ensure(segments.filter((segment) => !NON_FOLDER_SEGMENTS.includes(segment)));
    const note = await repository.createNote({
      title: frontMatter.title ?? fileName.replace(MARKDOWN_FILE_PATTERN, ""),
      notebookId,
    }, { id: plannedNoteId, createdAt: createdAtFromText(frontMatter.created) });
    if (notebookId !== null) {
      await importProperties(repository, { noteId: note.id, notebookId, valuesByName: frontMatter.properties ?? {} });
    }
    try {
      await writeMarkdownToBody(markdown, note.body, {
        noteExists: (noteId) => this.#plannedNoteIds.has(noteId) || repository.note(noteId) !== undefined,
        importedNoteIds: this.#importedNoteIds,
        attachFile: (relative) => this.#attachFile(source, relative),
      });
    } catch (error) {
      // 本文を書けなかったメモ（大きすぎるファイルなど）を、題だけの空のメモとして残さない。
      await repository.removeNotePermanently(note.id);
      throw error;
    }
  }

  async #attachFile(source: ImportSourceFile, relative: string): Promise<ImportedAttachment | null> {
    const path = resolveRelativePath(source.path, relative);
    const attached = path === null ? undefined : this.#sourcesByPath.get(path.toLowerCase());
    if (!attached || MARKDOWN_FILE_PATTERN.test(attached.path) || attached.bytes.length > MAX_ATTACHMENT_BYTES) {
      return null;
    }
    // 複数のメモが同じファイルを指していても、添付は 1 つにする。
    const stored = this.#storedAttachments.get(attached.path) ?? await storeAttachment(this.#repository, attached);
    this.#storedAttachments.set(attached.path, stored);
    return stored;
  }
}

// 先頭の項目に書いてあったプロパティを、メモに付ける。ノートブックに同じ名前のプロパティが無ければ、文字のプロパティとして足す。
async function importProperties(repository: ImportTargetRepository, input: { noteId: string; notebookId: string; valuesByName: Record<string, string | number | boolean> }): Promise<void> {
  for (const [name, writtenValue] of Object.entries(input.valuesByName)) {
    const properties = repository.notebooks().find((notebook) => notebook.id === input.notebookId)?.content.properties ?? [];
    const property = properties.find((candidate) => candidate.name === name)
      ?? await repository.saveNotebookProperty(input.notebookId, { name, type: "text", options: [], order: Math.max(0, ...properties.map((candidate) => candidate.order)) + 1 });
    await repository.setNotePropertyValue(input.noteId, property.id, propertyValueFromText(property.type, String(writtenValue)));
  }
}

async function storeAttachment(repository: ImportTargetRepository, source: ImportSourceFile): Promise<ImportedAttachment> {
  const fileName = source.path.split("/").pop() ?? source.path;
  const mimeType = mimeTypeOfFileName(fileName);
  const reference = await repository.storeAttachment({ bytes: source.bytes, mimeType, fileName });
  return { attachmentId: reference.id, fileName, mimeType, byteLength: source.bytes.length };
}

// フォルダのパスに当たるノートブックを探し、無ければ作る。
class NotebooksByPath {
  readonly #repository: ImportTargetRepository;

  constructor(repository: ImportTargetRepository) {
    this.#repository = repository;
  }

  // 根のファイル（フォルダの中に無いもの）は null。
  async ensure(directorySegments: string[]): Promise<string | null> {
    let parentId: string | null = null;
    for (const name of directorySegments) {
      const existing = this.#repository.notebooks().find((notebook) => notebook.content.name === name && notebook.content.parentId === parentId);
      parentId = (existing ?? await this.#repository.createNotebook(name, parentId)).id;
    }
    return parentId;
  }
}
