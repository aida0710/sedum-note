// 表の 3 方向の突き合わせ（ours・base・theirs の意味は attributeMerge.ts）。行と列を突き合わせてセルごとに比べ、
// 直していないセルは、背景色・列の幅・結合ごと残す。
//
// Markdown の表は結合を表せないので、base と theirs では、結合したセルが左上のマスと空のマスに分かれている
// （markdown/unmergedTable.ts）。空のマスが空のまま返ってくれば、結合を保つ。文字が入っていれば、結合を解く。

import type { JSONContent } from "@tiptap/core";
import { mergeAttributes, type ThreeWay } from "./attributeMerge";
import { comparableJson, comparableText } from "./documentJson";
import { alignSequences, pairMovedItems, type SequenceAlignment, textSimilarity } from "./sequenceAlignment";

const TABLE_HEADER_NODE = "tableHeader";
// 直した行と列は、少しも似ていなくても、前後の並びから同じものだと分かれば組にする。
const MIN_LINE_SIMILARITY = 0.01;

type CellMerger = (cell: ThreeWay<JSONContent>) => Promise<JSONContent["content"]>;
// 今の表の 1 マス。結合したセルは、占めているマスの全部に同じセルが入る。
type GridSquare = { cell: JSONContent; isTopLeft: boolean };

const cellsOf = (row: JSONContent | undefined): JSONContent[] => row?.content ?? [];
const spanOf = (cell: JSONContent, name: "colspan" | "rowspan"): number => Number(cell.attrs?.[name] ?? 1);

function gridOf(table: JSONContent): GridSquare[][] {
  const grid: GridSquare[][] = (table.content ?? []).map(() => []);
  (table.content ?? []).forEach((row, rowIndex) => {
    let column = 0;
    for (const cell of cellsOf(row)) {
      while (grid[rowIndex]![column] !== undefined) {
        column += 1;
      }
      for (let rowOffset = 0; rowOffset < spanOf(cell, "rowspan") && rowIndex + rowOffset < grid.length; rowOffset += 1) {
        for (let columnOffset = 0; columnOffset < spanOf(cell, "colspan"); columnOffset += 1) {
          grid[rowIndex + rowOffset]![column + columnOffset] = { cell, isTopLeft: rowOffset === 0 && columnOffset === 0 };
        }
      }
    }
  });
  return grid;
}

// 行（か列）の、セルごとの文字。
type TableLine = string[];

function lineSimilarity(left: TableLine, right: TableLine): number {
  const sameCells = left.filter((text, index) => text === right[index]).length / Math.max(left.length, right.length, 1);
  return Math.max(sameCells, textSimilarity(left.join("\n"), right.join("\n")), MIN_LINE_SIMILARITY);
}

function alignLines(oldItems: TableLine[], newItems: TableLine[]): SequenceAlignment {
  const input = { oldItems, newItems, keyOf: (line: TableLine) => JSON.stringify(line), similarityOf: lineSimilarity };
  return pairMovedItems(alignSequences(input), input);
}

const textsOf = (table: JSONContent): TableLine[] => (table.content ?? []).map((row) => cellsOf(row).map(comparableText));

type TableAlignment = { rows: SequenceAlignment; columns: SequenceAlignment };

function alignTables(base: JSONContent, theirs: JSONContent): TableAlignment {
  const [baseTexts, theirTexts] = [textsOf(base), textsOf(theirs)];
  // Markdown の表は、必ず 1 行目が見出しの行なので、見出しは見出しと組にする。
  const bodyRows = alignLines(baseTexts.slice(1), theirTexts.slice(1));
  const rows: SequenceAlignment = new Map([[0, 0], ...[...bodyRows].map(([newRow, oldRow]): [number, number] => [newRow + 1, oldRow + 1])]);
  // 列は、組になった行の文字だけで比べる（足した行と消した行の分で、違う列に見えないように）。
  const pairedRows = [...rows];
  const columnTexts = (texts: TableLine[], rowIndexes: number[]) => (texts[0] ?? []).map((_, column) => rowIndexes.map((row) => texts[row]?.[column] ?? ""));
  const columns = alignLines(columnTexts(baseTexts, pairedRows.map(([, oldRow]) => oldRow)), columnTexts(theirTexts, pairedRows.map(([newRow]) => newRow)));
  return { rows, columns };
}

// 結合したセルが、新しい表で占める所。
type MergedArea = { row: number; column: number; rowspan: number; colspan: number };

const isContiguous = (indexes: number[]): boolean => indexes.length > 0 && indexes.every((value, position) => value === indexes[0]! + position);

export async function mergeTable({ ours, base, theirs }: ThreeWay<JSONContent>, mergeCellContent: CellMerger): Promise<JSONContent> {
  const alignment = alignTables(base, theirs);
  const grid = gridOf(ours);
  // 見出しの行が無い表は、Markdown では空の見出しの行を足して書かれるので、その分だけ行の番号がずれる。
  const addedHeaderRows = cellsOf(ours.content?.[0]).some((cell) => cell.type === TABLE_HEADER_NODE) ? 0 : 1;
  const theirRows = theirs.content ?? [];
  const squareAt = (theirRow: number, theirColumn: number): GridSquare | undefined => {
    const [baseRow, baseColumn] = [alignment.rows.get(theirRow), alignment.columns.get(theirColumn)];
    return baseRow === undefined || baseColumn === undefined ? undefined : grid[baseRow - addedHeaderRows]?.[baseColumn];
  };
  const areas = mergedAreas({ theirRows, squareAt });
  const columnWidths = new Map<number, unknown>();
  theirRows.forEach((row, rowIndex) => cellsOf(row).forEach((_, columnIndex) => {
    const cell = squareAt(rowIndex, columnIndex)?.cell;
    if (cell && spanOf(cell, "colspan") === 1 && cell.attrs?.colwidth) {
      columnWidths.set(columnIndex, cell.attrs.colwidth);
    }
  }));

  const mergedRows: JSONContent[] = [];
  for (const [rowIndex, theirRow] of theirRows.entries()) {
    const baseRow = alignment.rows.get(rowIndex);
    if (rowIndex === 0 && addedHeaderRows === 1 && comparableText(theirRow).trim() === "") {
      continue;
    }
    const cells: JSONContent[] = [];
    for (const [columnIndex, theirCell] of cellsOf(theirRow).entries()) {
      const area = areas.find(({ row, column, rowspan, colspan }) => rowIndex >= row && rowIndex < row + rowspan && columnIndex >= column && columnIndex < column + colspan);
      if (area && (area.row !== rowIndex || area.column !== columnIndex)) {
        continue;
      }
      const square = squareAt(rowIndex, columnIndex);
      const baseCell = baseRow === undefined ? undefined : cellsOf(base.content?.[baseRow])[alignment.columns.get(columnIndex) ?? -1];
      if (!square || !baseCell || !square.isTopLeft) {
        cells.push({ ...theirCell, attrs: { ...theirCell.attrs, colwidth: columnWidths.get(columnIndex) ?? null } });
        continue;
      }
      const cellInput = { ours: square.cell, base: baseCell, theirs: theirCell };
      const colspan = area?.colspan ?? 1;
      cells.push({
        type: baseCell.type === theirCell.type ? square.cell.type : theirCell.type,
        attrs: {
          ...mergeAttributes({ ours: square.cell.attrs, base: baseCell.attrs, theirs: theirCell.attrs }),
          colspan,
          rowspan: area?.rowspan ?? 1,
          colwidth: colspan === spanOf(square.cell, "colspan") ? square.cell.attrs?.colwidth ?? null : null,
        },
        content: comparableJson(baseCell.content) === comparableJson(theirCell.content) ? square.cell.content : await mergeCellContent(cellInput),
      });
    }
    mergedRows.push({ ...theirRow, content: cells });
  }
  return { ...ours, attrs: mergeAttributes({ ours: ours.attrs, base: base.attrs, theirs: theirs.attrs }), content: mergedRows };
}

// 結合を保てるセルを探す。占めているマスが並んだまま残り、左上のほかが空のままのもの。
function mergedAreas({ theirRows, squareAt }: { theirRows: JSONContent[]; squareAt: (row: number, column: number) => GridSquare | undefined }): MergedArea[] {
  const squaresByCell = new Map<JSONContent, Array<{ row: number; column: number; isTopLeft: boolean; isEmpty: boolean }>>();
  theirRows.forEach((theirRow, row) => cellsOf(theirRow).forEach((theirCell, column) => {
    const square = squareAt(row, column);
    if (square && spanOf(square.cell, "colspan") * spanOf(square.cell, "rowspan") > 1) {
      squaresByCell.set(square.cell, [...(squaresByCell.get(square.cell) ?? []), { row, column, isTopLeft: square.isTopLeft, isEmpty: comparableText(theirCell).trim() === "" }]);
    }
  }));
  return [...squaresByCell.values()].flatMap((squares) => {
    const rows = [...new Set(squares.map(({ row }) => row))].sort((left, right) => left - right);
    const columns = [...new Set(squares.map(({ column }) => column))].sort((left, right) => left - right);
    const [first, ...others] = squares;
    const isKept = isContiguous(rows) && isContiguous(columns) && squares.length === rows.length * columns.length
      && first!.isTopLeft && others.every(({ isEmpty }) => isEmpty);
    return isKept ? [{ row: rows[0]!, column: columns[0]!, rowspan: rows.length, colspan: columns.length }] : [];
  });
}
