// 表の列の文字揃え。カーソルのある列（セルを選んでいれば、選んだ範囲の列）の全部のセルに同じ揃え方を付ける。
// Markdown の表は列ごとにしか揃え方を持てないので、セルごとではなく列ごとに付ける。

import type { Editor } from "@tiptap/react";
import { selectedRect, type TableMap } from "@tiptap/pm/tables";

export const COLUMN_ALIGNMENTS = ["left", "center", "right"] as const;
export type ColumnAlignment = (typeof COLUMN_ALIGNMENTS)[number];

// left から right の前までの列にかかる、全部のセルの位置（表の中での位置）。結合したセルは複数のマスを占めるので、同じセルを
// 2 回書き換えないように、位置で数える。
export function cellPositionsInColumns(map: TableMap, { left, right }: { left: number; right: number }): number[] {
  return [...new Set(map.map.filter((_, square) => square % map.width >= left && square % map.width < right))];
}

export function setColumnAlignment(editor: Editor, alignment: ColumnAlignment): boolean {
  return editor.chain().focus().command(({ state, tr, dispatch }) => {
    if (!editor.isActive("table")) {
      return false;
    }
    const { map, tableStart, left, right } = selectedRect(state);
    if (dispatch) {
      cellPositionsInColumns(map, { left, right }).forEach((cellPosition) => tr.setNodeAttribute(tableStart + cellPosition, "align", alignment));
    }
    return true;
  }).run();
}

// カーソルのある列の揃え方。付いていなければ null。
export function columnAlignmentAtSelection(editor: Editor): ColumnAlignment | null {
  const attributes = editor.isActive("tableHeader") ? editor.getAttributes("tableHeader") : editor.getAttributes("tableCell");
  const alignment = attributes.align;
  return COLUMN_ALIGNMENTS.find((candidate) => candidate === alignment) ?? null;
}
