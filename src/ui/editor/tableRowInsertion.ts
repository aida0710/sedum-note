// 表に行を足す。行のフィルターをかけている間は、足した行へカーソルを移す。
// フィルターは、カーソルのある行を隠さない（tableRowFilter.ts）。移さないと、足した空の行が条件に合わずにすぐ隠れ、
// 足せたのかが分からない。フィルターをかけていないときは、エディタの既定のとおり、カーソルは元の行に残す。

import { TextSelection } from "@tiptap/pm/state";
import { selectedRect, TableMap } from "@tiptap/pm/tables";
import type { Editor } from "@tiptap/react";
import { tableRowFilterKey } from "./tableRowFilter";

export function addTableRow(editor: Editor, side: "before" | "after"): boolean {
  if (!editor.isActive("table")) {
    return false;
  }
  const { top: selectedRowIndex, left: column } = selectedRect(editor.state);
  const added = side === "before" ? editor.commands.addRowBefore() : editor.commands.addRowAfter();
  if (!added || tableRowFilterKey.getState(editor.state) === null) {
    return added;
  }
  const { table, tableStart } = selectedRect(editor.state);
  const addedRowIndex = side === "before" ? selectedRowIndex : selectedRowIndex + 1;
  const cellPosition = tableStart + TableMap.get(table).positionAt(addedRowIndex, column, table);
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(cellPosition + 1))));
  return true;
}
