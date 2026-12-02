// 表の行のフィルター。選んだ列に言葉を含まない行を、画面から隠す。隠すだけで、行は消さない。
// 表示のための飾り（decoration）なので、本文は変わらず、同期もされない。メモを開き直すと解除される。

import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { selectedRect, TableMap } from "@tiptap/pm/tables";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { foldForSearch } from "../../core/notes/searchTextFolding";

// フィルターをかけている表（文書の中の位置）と、その条件。
export type TableRowFilter = { tablePosition: number; column: number; text: string };

type TableRowFilterMeta = { filter: TableRowFilter | null };

export const tableRowFilterKey = new PluginKey<TableRowFilter | null>("tableRowFilter");

const HEADER_CELL = "tableHeader";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    tableRowFilter: {
      // カーソルのある列に text を含む行だけを出す。
      filterTableRows: (text: string) => ReturnType;
      clearTableRowFilter: () => ReturnType;
    };
  }
}

function rowMatches(row: ProseMirrorNode, filter: TableRowFilter): boolean {
  const cell = row.child(Math.min(filter.column, row.childCount - 1));
  // ヘッダーの行は、いつも出す。
  return cell.type.name === HEADER_CELL || foldForSearch(cell.textContent).includes(foldForSearch(filter.text));
}

// cursorPosition のある行は、条件に合わなくても隠さない。フィルターをかけたまま足した行（まだ空）や、書いている途中の行が
// 目の前で消えないように。カーソルが別の行へ移ると、条件に合わない行は隠れる。
function filterDecorations(doc: ProseMirrorNode, filter: TableRowFilter | null, cursorPosition: number): DecorationSet {
  const table = filter ? doc.nodeAt(filter.tablePosition) : null;
  if (!filter || table?.type.name !== "table") {
    return DecorationSet.empty;
  }
  const decorations = [Decoration.node(filter.tablePosition, filter.tablePosition + table.nodeSize, { class: "rows-filtered" })];
  table.forEach((row, offset) => {
    const rowPosition = filter.tablePosition + 1 + offset;
    const holdsCursor = cursorPosition > rowPosition && cursorPosition < rowPosition + row.nodeSize;
    if (!rowMatches(row, filter) && !holdsCursor) {
      decorations.push(Decoration.node(rowPosition, rowPosition + row.nodeSize, { class: "filtered-out-row" }));
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const TableRowFilterExtension = Extension.create({
  name: "tableRowFilter",
  addCommands() {
    return {
      filterTableRows: (text) => ({ state, tr, dispatch, editor }) => {
        if (!editor.isActive("table") || text.trim() === "") {
          return false;
        }
        const { table, tableStart, left, top } = selectedRect(state);
        const filter: TableRowFilter = { tablePosition: tableStart - 1, column: left, text: text.trim() };
        tr.setMeta(tableRowFilterKey, { filter } satisfies TableRowFilterMeta);
        // カーソルのある行は隠さないので、条件に合わない行にカーソルがあれば、同じ列の先頭の行（ヘッダー）へ移す。
        // 移さないと、フィルターをかけた直後に、条件に合わない行が 1 つ残って見える。
        if (!rowMatches(table.child(top), filter)) {
          tr.setSelection(TextSelection.near(tr.doc.resolve(tableStart + TableMap.get(table).positionAt(0, left, table) + 1)));
        }
        dispatch?.(tr);
        return true;
      },
      clearTableRowFilter: () => ({ tr, dispatch }) => {
        dispatch?.(tr.setMeta(tableRowFilterKey, { filter: null } satisfies TableRowFilterMeta));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin<TableRowFilter | null>({
        key: tableRowFilterKey,
        state: {
          init: () => null,
          apply(transaction, current) {
            const meta = transaction.getMeta(tableRowFilterKey) as TableRowFilterMeta | undefined;
            if (meta) {
              return meta.filter;
            }
            if (!current || !transaction.docChanged) {
              return current;
            }
            // 表より前の文字が増減したら、表の位置を追いかける。表が消えたら解除する。
            const mapped = transaction.mapping.mapResult(current.tablePosition, 1);
            return mapped.deleted ? null : { ...current, tablePosition: mapped.pos };
          },
        },
        props: {
          decorations: (state) => filterDecorations(state.doc, tableRowFilterKey.getState(state) ?? null, state.selection.from),
        },
      }),
    ];
  },
});
