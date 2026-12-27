// 表を直す操作（行と列の追加・削除・移動・並べ替え、列の幅、文字揃え、背景色、結合、ヘッダー、セルの中身）。
// 表のノードを受け取り、直した表を返す。書き換えは、エディタの表のボタンと同じ部品（@tiptap/pm/tables）でする。
// 行と列は、画面に見えるマスの番号（0 から）で指す。結合したセルは、占めているマスのどれで指してもよい。

import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type Command, EditorState, type Transaction } from "@tiptap/pm/state";
import {
  addColumn, addRow, CellSelection, mergeCells, moveTableColumn, moveTableRow, removeColumn, removeRow, setCellAttr, splitCell, TableMap, type TableRect, toggleHeader,
} from "@tiptap/pm/tables";
import type { EditorColorName } from "../editor/editorColors";
import { type ColumnAlignment, cellPositionsInColumns } from "../editor/tableColumnAlignment";
import { type TableHeaders, tableHeadersOf } from "../editor/tableHeaders";
import { type SortDirection, tableSortedByColumn } from "../editor/tableRowOrder";
import { NoteToolError } from "./noteTool";

// マスの範囲（最後の行と列も含む）。
export type SquareRange = { firstRow: number; lastRow: number; firstColumn: number; lastColumn: number };
export type LineRange = { first: number; last: number };
export type CellContent = { row: number; column: number; content: ProseMirrorNode[] };

// 表 1 つだけの文書では、表の中身は 1 の位置から始まる。
const TABLE_START = 1;

const stateOf = (table: ProseMirrorNode): EditorState => EditorState.create({ doc: table.type.schema.node("doc", null, [table]) });

function transformed(table: ProseMirrorNode, transform: (transaction: Transaction, rect: TableRect) => void): ProseMirrorNode {
  const map = TableMap.get(table);
  const transaction = stateOf(table).tr;
  transform(transaction, { map, table, tableStart: TABLE_START, top: 0, left: 0, bottom: map.height, right: map.width });
  return transaction.doc.child(0);
}

// セルを選んでから、エディタのコマンドを動かす。動かせないとき（結合の途中で範囲が切れているなど）は null。
function commanded(table: ProseMirrorNode, range: SquareRange, command: Command): ProseMirrorNode | null {
  const map = TableMap.get(table);
  const state = stateOf(table);
  const positionOf = (row: number, column: number) => state.doc.resolve(TABLE_START + map.map[row * map.width + column]!);
  const selection = new CellSelection(positionOf(range.firstRow, range.firstColumn), positionOf(range.lastRow, range.lastColumn));
  let commandedTable: ProseMirrorNode | null = null;
  command(state.apply(state.tr.setSelection(selection)), (transaction) => { commandedTable = transaction.doc.child(0); });
  return commandedTable;
}

export function tableSizeOf(table: ProseMirrorNode): { rowCount: number; columnCount: number } {
  const { height, width } = TableMap.get(table);
  return { rowCount: height, columnCount: width };
}

export function cellAt(table: ProseMirrorNode, row: number, column: number): ProseMirrorNode {
  const map = TableMap.get(table);
  return table.nodeAt(map.map[row * map.width + column]!)!;
}

export function columnAlignmentsOf(table: ProseMirrorNode): Array<ColumnAlignment | null> {
  const map = TableMap.get(table);
  return Array.from({ length: map.width }, (_, column) => (table.nodeAt(map.map[column]!)?.attrs.align as ColumnAlignment | null | undefined) ?? null);
}

const lineNumbers = ({ first, last }: LineRange): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

export function withCellContents(table: ProseMirrorNode, cells: CellContent[]): ProseMirrorNode {
  return transformed(table, (transaction, { map }) => {
    for (const { row, column, content } of cells) {
      const position = transaction.mapping.map(TABLE_START + map.map[row * map.width + column]!);
      const cell = transaction.doc.nodeAt(position)!;
      transaction.replaceWith(position + 1, position + 1 + cell.content.size, content);
    }
  });
}

// row の前に、空の行を count 行足す。文字揃えは列ごとのものなので、足した行のセルにも付ける。
export function withRowsAdded(table: ProseMirrorNode, row: number, count: number): ProseMirrorNode {
  if (row === 0 && tableHeadersOf(table).row) {
    // ヘッダーは一番上の行に付けたままにする。ヘッダー行の下に足してから、今のヘッダー行の中身を、その下へ移す。
    return withRowMoved(withRowsAdded(table, 1, count), 0, count);
  }
  const alignments = columnAlignmentsOf(table);
  let tableWithRows = table;
  for (let added = 0; added < count; added += 1) {
    tableWithRows = transformed(tableWithRows, (transaction, rect) => void addRow(transaction, rect, row + added));
  }
  const addedRows = { first: row, last: row + count - 1 };
  return transformed(tableWithRows, (transaction, { map }) => lineNumbers(addedRows).forEach((addedRow) => alignments.forEach((alignment, column) => {
    const position = TABLE_START + map.map[addedRow * map.width + column]!;
    // 行をまたぐ結合の中に足したときは、上の行から続くセルなので、もう付いている。
    if (alignment !== null && transaction.doc.nodeAt(position)?.attrs.align !== alignment) {
      transaction.setNodeAttribute(position, "align", alignment);
    }
  })));
}

// column の前に、空の列を count 列足す。
export function withColumnsAdded(table: ProseMirrorNode, column: number, count: number): ProseMirrorNode {
  if (column === 0 && tableHeadersOf(table).column) {
    return withColumnMoved(withColumnsAdded(table, 1, count), 0, count);
  }
  let tableWithColumns = table;
  for (let added = 0; added < count; added += 1) {
    tableWithColumns = transformed(tableWithColumns, (transaction, rect) => void addColumn(transaction, rect, column + added));
  }
  return tableWithColumns;
}

export function withoutRows(table: ProseMirrorNode, rows: LineRange): ProseMirrorNode {
  return withoutLines(table, rows, { count: tableSizeOf(table).rowCount, name: "row", remove: removeRow });
}

export function withoutColumns(table: ProseMirrorNode, columns: LineRange): ProseMirrorNode {
  return withoutLines(table, columns, { count: tableSizeOf(table).columnCount, name: "column", remove: removeColumn });
}

type RemovedLines = { count: number; name: string; remove: (transaction: Transaction, rect: TableRect, index: number) => void };

function withoutLines(table: ProseMirrorNode, lines: LineRange, { count, name, remove }: RemovedLines): ProseMirrorNode {
  if (lines.last - lines.first + 1 >= count) {
    throw new NoteToolError(`this would delete every ${name}; to delete the table itself, use edit_note_blocks`);
  }
  // 後ろから消せば、前の番号は変わらない。
  return lineNumbers(lines).reduceRight((remaining, index) => transformed(remaining, (transaction, rect) => remove(transaction, rect, index)), table);
}

const firstSquares: SquareRange = { firstRow: 0, lastRow: 0, firstColumn: 0, lastColumn: 0 };
const MERGED_CELLS_IN_THE_WAY = "merged cells are in the way; split them first";

export function withRowMoved(table: ProseMirrorNode, from: number, to: number): ProseMirrorNode {
  return editedOrRefused(from === to ? table : commanded(table, firstSquares, moveTableRow({ from, to, select: false })), MERGED_CELLS_IN_THE_WAY);
}

export function withColumnMoved(table: ProseMirrorNode, from: number, to: number): ProseMirrorNode {
  return editedOrRefused(from === to ? table : commanded(table, firstSquares, moveTableColumn({ from, to, select: false })), MERGED_CELLS_IN_THE_WAY);
}

export function withRowsSorted(table: ProseMirrorNode, column: number, direction: SortDirection): ProseMirrorNode {
  return editedOrRefused(tableSortedByColumn(table, column, direction), MERGED_CELLS_IN_THE_WAY);
}

// 列の幅（px）。null は、幅を決めない。
export function withColumnWidth(table: ProseMirrorNode, columns: LineRange, width: number | null): ProseMirrorNode {
  return transformed(table, (transaction, { map }) => {
    for (const cellPosition of cellPositionsInColumns(map, { left: columns.first, right: columns.last + 1 })) {
      const { colspan, colwidth } = table.nodeAt(cellPosition)!.attrs as { colspan: number; colwidth: number[] | null };
      const leftColumn = map.colCount(cellPosition);
      // 結合したセルは、占める列の数だけ幅を持つ。0 は、幅を決めていない列。
      const widths = Array.from({ length: colspan }, (_, offset) => {
        const column = leftColumn + offset;
        return column >= columns.first && column <= columns.last ? width ?? 0 : colwidth?.[offset] ?? 0;
      });
      transaction.setNodeAttribute(TABLE_START + cellPosition, "colwidth", widths.some((value) => value > 0) ? widths : null);
    }
  });
}

export function withColumnAlignment(table: ProseMirrorNode, columns: LineRange, alignment: ColumnAlignment): ProseMirrorNode {
  return transformed(table, (transaction, { map }) =>
    cellPositionsInColumns(map, { left: columns.first, right: columns.last + 1 }).forEach((cellPosition) => transaction.setNodeAttribute(TABLE_START + cellPosition, "align", alignment)));
}

// 背景色。null は、色を外す。もうその色なら、表はそのまま。
export function withCellBackground(table: ProseMirrorNode, range: SquareRange, color: EditorColorName | null): ProseMirrorNode {
  return commanded(table, range, setCellAttr("backgroundColor", color)) ?? table;
}

export function withCellsMerged(table: ProseMirrorNode, range: SquareRange): ProseMirrorNode {
  return editedOrRefused(commanded(table, range, mergeCells), "these cells cannot be merged; the range must hold more than one cell and must not cut through a merged cell");
}

export function withCellSplit(table: ProseMirrorNode, row: number, column: number): ProseMirrorNode {
  return editedOrRefused(commanded(table, { firstRow: row, lastRow: row, firstColumn: column, lastColumn: column }, splitCell), "this cell is not merged");
}

export function withHeaders(table: ProseMirrorNode, wanted: Partial<TableHeaders>): ProseMirrorNode {
  return (["row", "column"] as const).reduce((current, line) => {
    let result = current;
    // 一部のセルだけがヘッダーの表は、1 回目の切り替えで全部がヘッダーになるので、外すには 2 回切り替える。
    for (let toggled = 0; toggled < 2 && wanted[line] !== undefined && tableHeadersOf(result)[line] !== wanted[line]; toggled += 1) {
      result = commanded(result, firstSquares, toggleHeader(line)) ?? result;
    }
    return result;
  }, table);
}

function editedOrRefused(table: ProseMirrorNode | null, problem: string): ProseMirrorNode {
  if (table === null) {
    throw new NoteToolError(problem);
  }
  return table;
}
