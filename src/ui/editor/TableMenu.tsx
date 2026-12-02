// ツールバーの表のメニュー。表の外では表の挿入、表の中では行・列の追加・移動・削除、ソートとフィルター、セルの結合、ヘッダー、列の揃え方、背景色を出す。

import type { Editor } from "@tiptap/react";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowDownWideNarrow, ArrowLeft, ArrowRight, ArrowUp, ArrowUpNarrowWide, BetweenHorizontalEnd,
  BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, Check, FunnelX, ListFilter, type LucideIcon, PanelLeft, PanelTop, Table,
  TableCellsMerge, TableCellsSplit, Trash2,
} from "lucide-react";
import { useState } from "react";
import { translate, type MessageKey } from "../i18n/translate";
import { PopupMenu } from "../shared/PopupMenu";
import { ColorChoices } from "./ColorChoices";
import { isEditorColorName } from "./editorColors";
import { NEW_TABLE_SIZE } from "./slashCommands";
import { type ColumnAlignment, columnAlignmentAtSelection, setColumnAlignment } from "./tableColumnAlignment";
import { tableHeadersAtSelection } from "./tableHeaders";
import { tableRowFilterKey } from "./tableRowFilter";
import { addTableRow } from "./tableRowInsertion";
import { canSortRows, moveRowOrColumn, sortRowsByColumn } from "./tableRowOrder";
import { useDialogs } from "../shared/DialogProvider";
import { ICON_SIZE } from "../shared/iconSizes";

type TableMenuProps = { editor: Editor; insideTable: boolean };

const COLUMN_ALIGNMENTS: Array<{ alignment: ColumnAlignment; label: MessageKey; Icon: LucideIcon }> = [
  { alignment: "left", label: "editor.table.alignLeft", Icon: AlignLeft },
  { alignment: "center", label: "editor.table.alignCenter", Icon: AlignCenter },
  { alignment: "right", label: "editor.table.alignRight", Icon: AlignRight },
];

type MenuItemOptions = { danger?: boolean; disabled?: boolean; checked?: boolean };

export function TableMenu({ editor, insideTable }: TableMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const item = (label: MessageKey, Icon: LucideIcon, run: () => void, { danger = false, disabled = false, checked }: MenuItemOptions = {}) => (
    <button type="button" className={`menu-item${danger ? " danger" : ""}${checked ? " on" : ""}`} disabled={disabled}
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={checked}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => { setAnchor(null); run(); }}>
      <Icon size={ICON_SIZE.row} />{translate(label)}
      {checked && <Check size={ICON_SIZE.row} className="menu-check" />}
    </button>
  );
  const commands = () => editor.chain().focus();
  const dialogs = useDialogs();
  const rowFilter = tableRowFilterKey.getState(editor.state) ?? null;
  const askRowFilter = async () => {
    const text = await dialogs.prompt({ title: translate("editor.table.filterRows"), message: translate("editor.table.filterRowsPrompt"), confirmLabel: translate("common.apply"), initialValue: rowFilter?.text ?? "" });
    if (text !== null && text.trim() !== "") {
      editor.chain().focus().filterTableRows(text).run();
    } else if (text !== null) {
      editor.commands.clearTableRowFilter();
    }
  };
  // メニューを開いた時点の表の状態。押すとメニューを閉じるので、開いている間は変わらない。
  const headers = tableHeadersAtSelection(editor);
  const columnAlignment = columnAlignmentAtSelection(editor);
  const cellAttributes = editor.isActive("tableHeader") ? editor.getAttributes("tableHeader") : editor.getAttributes("tableCell");
  const cellBackground = isEditorColorName(cellAttributes.backgroundColor) ? cellAttributes.backgroundColor : null;
  return (
    <>
      <button type="button" className={`tool${insideTable ? " on" : ""}`} title={translate("editor.table")} aria-label={translate("editor.table")}
        aria-haspopup="menu" onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        <Table size={ICON_SIZE.button} />
      </button>
      {anchor && (
        <PopupMenu anchor={anchor} onClose={() => setAnchor(null)} align="start" takesFocus={false}>
          {!insideTable && item("editor.table.insert", Table, () =>
            commands().insertTable(NEW_TABLE_SIZE).run())}
          {insideTable && (
            <div className="table-menu">
              {item("editor.table.addRowBefore", BetweenHorizontalStart, () => addTableRow(editor, "before"))}
              {item("editor.table.addRowAfter", BetweenHorizontalEnd, () => addTableRow(editor, "after"))}
              {item("editor.table.addColumnBefore", BetweenVerticalStart, () => commands().addColumnBefore().run())}
              {item("editor.table.addColumnAfter", BetweenVerticalEnd, () => commands().addColumnAfter().run())}
              <div className="menu-separator" />
              {item("editor.table.moveRowUp", ArrowUp, () => moveRowOrColumn(editor, "up"))}
              {item("editor.table.moveRowDown", ArrowDown, () => moveRowOrColumn(editor, "down"))}
              {item("editor.table.moveColumnLeft", ArrowLeft, () => moveRowOrColumn(editor, "left"))}
              {item("editor.table.moveColumnRight", ArrowRight, () => moveRowOrColumn(editor, "right"))}
              <div className="menu-separator" />
              {item("editor.table.sortAscending", ArrowUpNarrowWide, () => sortRowsByColumn(editor, "ascending"), { disabled: !canSortRows(editor) })}
              {item("editor.table.sortDescending", ArrowDownWideNarrow, () => sortRowsByColumn(editor, "descending"), { disabled: !canSortRows(editor) })}
              {item("editor.table.filterRows", ListFilter, () => void askRowFilter())}
              {rowFilter !== null && item("editor.table.clearRowFilter", FunnelX, () => editor.commands.clearTableRowFilter())}
              <div className="menu-separator" />
              {item("editor.table.mergeCells", TableCellsMerge, () => commands().mergeCells().run(), { disabled: !editor.can().mergeCells() })}
              {item("editor.table.splitCell", TableCellsSplit, () => commands().splitCell().run(), { disabled: !editor.can().splitCell() })}
              <div className="menu-separator" />
              {item("editor.table.headerRow", PanelTop, () => commands().toggleHeaderRow().run(), { checked: headers.row })}
              {item("editor.table.headerColumn", PanelLeft, () => commands().toggleHeaderColumn().run(), { checked: headers.column })}
              <div className="menu-separator" />
              <div className="choice-grid table-menu-choices" role="group">
                {COLUMN_ALIGNMENTS.map(({ alignment, label, Icon }) => (
                  <button key={alignment} type="button" className={`choice${columnAlignment === alignment ? " on" : ""}`}
                    title={translate(label)} aria-label={translate(label)} aria-pressed={columnAlignment === alignment}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => { setAnchor(null); setColumnAlignment(editor, alignment); }}>
                    <Icon size={ICON_SIZE.button} />
                  </button>
                ))}
              </div>
              <div className="menu-separator" />
              <div className="menu-heading">{translate("editor.table.cellBackground")}</div>
              <ColorChoices appearance="background" selected={cellBackground}
                onChoose={(colorName) => { setAnchor(null); commands().setCellAttribute("backgroundColor", colorName).run(); }} />
              <div className="menu-separator" />
              {item("editor.table.deleteRow", Trash2, () => commands().deleteRow().run())}
              {item("editor.table.deleteColumn", Trash2, () => commands().deleteColumn().run())}
              {item("editor.table.delete", Trash2, () => commands().deleteTable().run(), { danger: true })}
            </div>
          )}
        </PopupMenu>
      )}
    </>
  );
}
