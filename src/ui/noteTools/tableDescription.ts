// 表を AI に見せる形にする。セルの中身と、Markdown の表には書けないもの（列の幅、背景色、結合、ヘッダー列）。

import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TableMap } from "@tiptap/pm/tables";
import { tableHeadersOf } from "../editor/tableHeaders";
import type { BodyExportContext } from "../markdown/markdownDocument";
import { cellMarkdownOf } from "./tableCellMarkdown";
import { columnAlignmentsOf, tableSizeOf } from "./tableEdits";

type PlacedCell = { cell: ProseMirrorNode; row: number; column: number; rowSpan: number; columnSpan: number };

function placedCellsOf(table: ProseMirrorNode): PlacedCell[] {
  const map = TableMap.get(table);
  return [...new Set(map.map)].map((position) => {
    const { top, left, bottom, right } = map.findCell(position);
    return { cell: table.nodeAt(position)!, row: top, column: left, rowSpan: bottom - top, columnSpan: right - left };
  });
}

function columnWidthsOf(cells: PlacedCell[], columnCount: number): Array<number | null> {
  return Array.from({ length: columnCount }, (_, column) => {
    const widths = cells.flatMap(({ cell, column: left }) => (cell.attrs.colwidth as number[] | null)?.[column - left] ?? []);
    return widths.find((width) => width > 0) ?? null;
  });
}

export function describeTable(table: ProseMirrorNode, exportContext: BodyExportContext) {
  const { rowCount, columnCount } = tableSizeOf(table);
  const cells = placedCellsOf(table);
  const rows = Array.from({ length: rowCount }, () => new Array<string>(columnCount).fill(""));
  cells.forEach(({ cell, row, column }) => { rows[row]![column] = cellMarkdownOf(cell, exportContext); });
  const headers = tableHeadersOf(table);
  const alignments = columnAlignmentsOf(table);
  return {
    rowCount,
    columnCount,
    rows,
    hasHeaderRow: headers.row,
    hasHeaderColumn: headers.column,
    columns: columnWidthsOf(cells, columnCount).map((width, column) => ({ width, alignment: alignments[column] ?? null })),
    mergedCells: cells.filter(({ rowSpan, columnSpan }) => rowSpan * columnSpan > 1).map(({ row, column, rowSpan, columnSpan }) => ({ row, column, rowSpan, columnSpan })),
    cellColors: cells.flatMap(({ cell, row, column }) => (cell.attrs.backgroundColor ? [{ row, column, color: cell.attrs.backgroundColor as string }] : [])),
  };
}
