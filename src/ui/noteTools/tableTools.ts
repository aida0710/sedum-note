// メモの表を読む・直すツール。セル、行と列、書式（列の幅・背景色・結合・文字揃え・ヘッダー）を、表の全体を書き直さずに変える。

import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { titleOrFirstLine } from "../../core/notes/noteTitles";
import { EDITOR_COLOR_NAMES, type EditorColorName } from "../editor/editorColors";
import { TABLE_CELL_MIN_WIDTH } from "../editor/editorExtensions";
import { COLUMN_ALIGNMENTS, type ColumnAlignment } from "../editor/tableColumnAlignment";
import type { SortDirection } from "../editor/tableRowOrder";
import type { MarkdownImportProblem } from "../markdown/markdownDocument";
import { partialBodyRevisionOf } from "./bodyRevision";
import { findTable } from "./bodyTables";
import { bodyJsonOf } from "./documentJson";
import { bodyChangeTo, bodyDocumentOf } from "./noteBodyChange";
import { BODY_REVISION_SCHEMA, DRY_RUN_SCHEMA, type NoteBodyEditor } from "./noteBodyEdit";
import { ALWAYS_CURRENT, type NoteTool, NoteToolError, type ToolArguments } from "./noteTool";
import type { NoteToolContext } from "./noteToolContext";
import { cellContentsFromMarkdown, rewrittenCellContents } from "./tableCellMarkdown";
import { describeTable } from "./tableDescription";
import {
  cellAt, type LineRange, tableSizeOf, withCellBackground, withCellContents, withCellsMerged, withCellSplit, withColumnAlignment, withColumnMoved, withColumnsAdded,
  withColumnWidth, withHeaders, withoutColumns, withoutRows, withRowMoved, withRowsAdded, withRowsSorted,
} from "./tableEdits";
import { NOTE_ID_PROPERTY, objectSchema, optionalBoolean } from "./toolArguments";

const TABLE_INDEX_SCHEMA = { type: "integer", description: "Which table, counting from 0 at the top of the note. Needed only when the note has more than one" };
const SORT_DIRECTIONS = ["ascending", "descending"] as const satisfies readonly SortDirection[];

export function tableReadTool({ noteOf, exportContext }: NoteToolContext): NoteTool {
  return {
    name: "get_table",
    title: "Read a table",
    description: "Returns one table of a note cell by cell, with the formatting that Markdown cannot show: column widths, alignment, cell colors, merged cells and headers. Rows and columns are numbered from 0, and row 0 is the first row the user sees (the header row, if there is one). A merged cell has its text in its top left square; the other squares it covers are empty. Pass bodyRevision and the numbers to edit_table.",
    category: "read",
    destructiveHint: false,
    inputSchema: objectSchema({ ...NOTE_ID_PROPERTY, tableIndex: TABLE_INDEX_SCHEMA }, ["noteId"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      return {
        preview: { kind: "readNoteBlocks", noteId: note.id, title: titleOrFirstLine(note) },
        isCurrent: ALWAYS_CURRENT,
        run: async () => {
          const { table, tableIndex, tableCount } = findTable(bodyJsonOf(note.body), toolArguments.tableIndex as number | undefined);
          return { noteId: note.id, title: note.content.title, bodyRevision: partialBodyRevisionOf(note.body), tableIndex, tableCount, ...describeTable(table, exportContext) };
        },
      };
    },
  };
}

// 引数の行・列の番号を読む。表に無い番号なら断る。
function lineReaderOf(toolArguments: ToolArguments) {
  const numberOf = (name: string): number => {
    const value = toolArguments[name];
    if (typeof value !== "number") {
      throw new NoteToolError(`${String(toolArguments.operation)} needs ${name}`);
    }
    return value;
  };
  const inTable = (value: number, name: string, count: number): number => {
    if (value < 0 || value >= count) {
      throw new NoteToolError(`${name} must be from 0 to ${count - 1}`);
    }
    return value;
  };
  return {
    inTable,
    line: (name: string, count: number) => inTable(numberOf(name), name, count),
    // 足す位置（この番号の前）。無ければ終わり。
    insertionPoint: (name: string, count: number) => (toolArguments[name] === undefined ? count : inTable(numberOf(name), name, count + 1)),
    // 終わりの番号が無ければ、初めの 1 つだけ。
    range: (firstName: string, lastName: string, count: number): LineRange => {
      const first = inTable(numberOf(firstName), firstName, count);
      const last = toolArguments[lastName] === undefined ? first : inTable(numberOf(lastName), lastName, count);
      return { first: Math.min(first, last), last: Math.max(first, last) };
    },
  };
}

type TableEdit = (table: ProseMirrorNode, toolArguments: ToolArguments) => Promise<{ table: ProseMirrorNode; problems?: MarkdownImportProblem[] }>;

function tableEditsOf({ exportContext, importContext }: NoteToolContext) {
  const nodesOf = (table: ProseMirrorNode, content: JSONContent[]) => content.map((node) => table.type.schema.nodeFromJSON(node));

  const setCells: TableEdit = async (table, toolArguments) => {
    const cells = (toolArguments.cells as Array<{ row: number; column: number; markdown: string }> | undefined) ?? [];
    const { inTable } = lineReaderOf(toolArguments);
    const { rowCount, columnCount } = tableSizeOf(table);
    if (cells.length === 0) {
      throw new NoteToolError("setCells needs cells");
    }
    cells.forEach(({ row, column }, index) => { inTable(row, `cells[${index}].row`, rowCount); inTable(column, `cells[${index}].column`, columnCount); });
    const { contents, problems } = await rewrittenCellContents(cells.map(({ row, column, markdown }) => ({ cell: cellAt(table, row, column), markdown })), { exportContext, importContext });
    return { table: withCellContents(table, cells.map(({ row, column }, index) => ({ row, column, content: nodesOf(table, contents[index]!) }))), problems };
  };

  // 足した行（か列）に、渡された中身を入れる。squareOf は、何本目の何番目のマスかを、表の行と列にする。
  const filled = async (table: ProseMirrorNode, lines: string[][], squareOf: (line: number, offset: number) => { row: number; column: number }) => {
    const squares = lines.flatMap((markdowns, line) => markdowns.map((markdown, offset) => ({ ...squareOf(line, offset), markdown }))).filter(({ markdown }) => markdown.trim() !== "");
    const { contents, problems } = await cellContentsFromMarkdown(squares.map(({ markdown }) => markdown), importContext);
    return { table: withCellContents(table, squares.map(({ row, column }, index) => ({ row, column, content: nodesOf(table, contents[index]!) }))), problems };
  };
  const linesToAdd = (toolArguments: ToolArguments, cellCount: number): string[][] => {
    const lines = (toolArguments.lines as string[][] | undefined) ?? [[]];
    const tooLong = lines.findIndex((line) => line.length > cellCount);
    if (tooLong !== -1) {
      throw new NoteToolError(`lines[${tooLong}] has ${lines[tooLong]!.length} cells, but there is room for ${cellCount}`);
    }
    return lines;
  };
  const insertRows: TableEdit = async (table, toolArguments) => {
    const { rowCount, columnCount } = tableSizeOf(table);
    const [row, lines] = [lineReaderOf(toolArguments).insertionPoint("row", rowCount), linesToAdd(toolArguments, columnCount)];
    return filled(withRowsAdded(table, row, lines.length), lines, (line, offset) => ({ row: row + line, column: offset }));
  };
  const insertColumns: TableEdit = async (table, toolArguments) => {
    const { rowCount, columnCount } = tableSizeOf(table);
    const [column, lines] = [lineReaderOf(toolArguments).insertionPoint("column", columnCount), linesToAdd(toolArguments, rowCount)];
    return filled(withColumnsAdded(table, column, lines.length), lines, (line, offset) => ({ row: offset, column: column + line }));
  };

  // 中身を読まずに済む操作。
  type SimpleEdit = (table: ProseMirrorNode, reader: ReturnType<typeof lineReaderOf> & { rowCount: number; columnCount: number }, toolArguments: ToolArguments) => ProseMirrorNode;
  const simple = (edit: SimpleEdit): TableEdit => async (table, toolArguments) => ({ table: edit(table, { ...lineReaderOf(toolArguments), ...tableSizeOf(table) }, toolArguments) });
  const squaresOf: (reader: Parameters<SimpleEdit>[1]) => Parameters<typeof withCellBackground>[1] = ({ range, rowCount, columnCount }) => {
    const [rows, columns] = [range("row", "lastRow", rowCount), range("column", "lastColumn", columnCount)];
    return { firstRow: rows.first, lastRow: rows.last, firstColumn: columns.first, lastColumn: columns.last };
  };
  const givenChoice = <Choice>(toolArguments: ToolArguments, name: string): Choice => {
    if (toolArguments[name] === undefined) {
      throw new NoteToolError(`${String(toolArguments.operation)} needs ${name}`);
    }
    return toolArguments[name] as Choice;
  };

  return {
    setCells,
    insertRows,
    insertColumns,
    deleteRows: simple((table, { range, rowCount }) => withoutRows(table, range("row", "lastRow", rowCount))),
    deleteColumns: simple((table, { range, columnCount }) => withoutColumns(table, range("column", "lastColumn", columnCount))),
    moveRow: simple((table, { line, rowCount }) => withRowMoved(table, line("row", rowCount), line("toRow", rowCount))),
    moveColumn: simple((table, { line, columnCount }) => withColumnMoved(table, line("column", columnCount), line("toColumn", columnCount))),
    sortRows: simple((table, { line, columnCount }, toolArguments) => withRowsSorted(table, line("column", columnCount), (toolArguments.direction as SortDirection | undefined) ?? "ascending")),
    setColumnWidth: simple((table, { range, columnCount }, toolArguments) => {
      const width = givenChoice<number | null>(toolArguments, "width");
      return withColumnWidth(table, range("column", "lastColumn", columnCount), width === null ? null : Math.max(TABLE_CELL_MIN_WIDTH, width));
    }),
    setAlignment: simple((table, { range, columnCount }, toolArguments) => withColumnAlignment(table, range("column", "lastColumn", columnCount), givenChoice<ColumnAlignment>(toolArguments, "alignment"))),
    setBackground: simple((table, reader, toolArguments) => withCellBackground(table, squaresOf(reader), givenChoice<EditorColorName | null>(toolArguments, "color"))),
    mergeCells: simple((table, reader) => withCellsMerged(table, squaresOf(reader))),
    splitCell: simple((table, { line, rowCount, columnCount }) => withCellSplit(table, line("row", rowCount), line("column", columnCount))),
    setHeaders: simple((table, _reader, toolArguments) => {
      const wanted = { row: optionalBoolean(toolArguments, "headerRow"), column: optionalBoolean(toolArguments, "headerColumn") };
      if (wanted.row === undefined && wanted.column === undefined) {
        throw new NoteToolError("setHeaders needs headerRow or headerColumn");
      }
      return withHeaders(table, wanted);
    }),
  } satisfies Record<string, TableEdit>;
}

export type TableOperation = keyof ReturnType<typeof tableEditsOf>;

export function tableEditTool(context: NoteToolContext, editNoteBody: NoteBodyEditor): NoteTool {
  const { noteOf, exportContext } = context;
  const edits = tableEditsOf(context);
  return {
    name: "edit_table",
    title: "Edit a table",
    description: [
      "Changes one table of a note and leaves everything else as it is. Rows and columns are numbered from 0 as in get_table. Operations and what they take:",
      "setCells: cells. insertRows: lines, one list of cell texts for each new row, put before row (default: at the end). insertColumns: lines, one list of cell texts from top to bottom for each new column, put before column (default: at the right).",
      "deleteRows: row, lastRow. deleteColumns: column, lastColumn. moveRow: row, toRow. moveColumn: column, toColumn. sortRows: column, direction (the header row stays on top).",
      "setColumnWidth: column, lastColumn, width. setAlignment: column, lastColumn, alignment. setBackground: row, column, lastRow, lastColumn, color. mergeCells: row, column, lastRow, lastColumn. splitCell: row, column. setHeaders: headerRow, headerColumn.",
    ].join("\n"),
    category: "edit",
    destructiveHint: true,
    inputSchema: objectSchema({
      ...NOTE_ID_PROPERTY,
      bodyRevision: BODY_REVISION_SCHEMA,
      tableIndex: TABLE_INDEX_SCHEMA,
      operation: { type: "string", enum: Object.keys(edits) },
      cells: {
        type: "array",
        items: objectSchema({ row: { type: "integer" }, column: { type: "integer" }, markdown: { type: "string", description: "The new text of the cell, as inline Markdown" } }, ["row", "column", "markdown"]),
      },
      lines: { type: "array", items: { type: "array", items: { type: "string" } }, description: "The cells of each new row or column, as inline Markdown. [[]] adds one blank line" },
      row: { type: "integer" },
      column: { type: "integer" },
      lastRow: { type: "integer", description: "The last row of the range, itself included (default: row)" },
      lastColumn: { type: "integer", description: "The last column of the range, itself included (default: column)" },
      toRow: { type: "integer", description: "The number the row has after the move" },
      toColumn: { type: "integer", description: "The number the column has after the move" },
      direction: { type: "string", enum: SORT_DIRECTIONS },
      width: { type: ["integer", "null"], description: `In pixels, at least ${TABLE_CELL_MIN_WIDTH}, or null to fit the text` },
      alignment: { type: "string", enum: COLUMN_ALIGNMENTS },
      color: { type: ["string", "null"], enum: [...EDITOR_COLOR_NAMES, null], description: "null removes the color" },
      headerRow: { type: "boolean", description: "Whether the first row is a header" },
      headerColumn: { type: "boolean", description: "Whether the first column is a header" },
      dryRun: DRY_RUN_SCHEMA,
    }, ["noteId", "bodyRevision", "operation"]),
    prepare: async (toolArguments) => {
      const note = noteOf(toolArguments);
      const operation = toolArguments.operation as TableOperation;
      let editedTable: Record<string, unknown> = {};
      return editNoteBody({
        note,
        toolArguments,
        preview: (described) => ({ kind: "editTable", ...described, operation }),
        createChange: async () => {
          const { table: current, tableIndex, replacedBy } = findTable(bodyJsonOf(note.body), toolArguments.tableIndex as number | undefined);
          const { table, problems } = await edits[operation](current, toolArguments);
          editedTable = { tableIndex, ...tableSizeOf(table) };
          return bodyChangeTo({ body: note.body, newDocument: bodyDocumentOf(replacedBy(table).content ?? []), exportContext, problems });
        },
        describeMore: () => editedTable,
      });
    },
  };
}
