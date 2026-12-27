// エディタに入れる機能。保存する文書の形（Yjs の XmlFragment の中のノード名）はこの組み合わせで
// 決まるので、機能を外すと、その形を使った既存のメモが読めなくなる。機能を足したら、
// 足す前のアプリがそのノードを消さないよう、DATA_FORMAT_VERSION（core/format/dataFormat.ts）を上げる。

import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Collaboration from "@tiptap/extension-collaboration";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type * as Y from "yjs";
import { NOTE_TOOL_ORIGIN } from "../../core/notes/recordDocument";
import { translate } from "../i18n/translate";
import { AttachmentFile } from "./attachmentFileNode";
import { AttachmentImage } from "./attachmentImageNode";
import { BlockMath, InlineMath } from "./mathNodes";
import { MermaidDiagrams } from "./mermaidDiagrams";
import { NoteLink } from "./noteLinkNode";
import { NoteQuery } from "./noteQueryNode";
import { SearchHighlight } from "./searchHighlightExtension";
import { SlashCommands } from "./slashCommandExtension";
import { Callout } from "./calloutNode";
import { Column, Columns } from "./columnsNode";
import { Drawing, DrawingStrokeNode } from "./drawingNode";
import { Embed } from "./embedNode";
import { Folding } from "./folding";
import { FootnoteReference } from "./footnoteNode";
import { HEADING_LEVELS } from "./headingLevels";
import { Zoom } from "./zoom";
import { Highlight } from "./highlightMark";
import { DateTimeShortcuts } from "./insertDateTime";
import { BlockDragHandle } from "./blockDragHandle";
import { MarkdownShortcutUndo } from "./markdownShortcutUndo";
import { KeepTabInEditor } from "./keepTabInEditor";
import { JapaneseMarkdownShortcuts } from "./japaneseMarkdownShortcuts";
import { SelectedBlockTyping } from "./selectedBlockTyping";
import { BlockStartBackspace } from "./blockStartBackspace";
import { TableBoundaryKeys } from "./tableBoundaryKeys";
import { TitleBodyNavigation } from "./titleBodyNavigation";
import { TaskItemKeys } from "./taskItemKeys";
import { TaskCheckHapticFeedback } from "./taskCheckHapticFeedback";
import { SelectAllInSteps } from "./selectAllInSteps";
import { FoldedBlockKeys } from "./foldedBlockKeys";
import { ZoomOutOnEscape } from "./zoomOutOnEscape";
import { BlockKeys } from "./blockKeys";
import { BlockEmbed } from "./blockEmbedNode";
import { BlockIds } from "./blockIds";
import { ColoredTableCell, ColoredTableHeader } from "./tableCellBackground";
import { TableRowFilterExtension } from "./tableRowFilter";
import { TableShortcuts } from "./tableShortcuts";
import { TextColor } from "./textColorMark";
import { DueMarks } from "./dueMarks";
import { TypewriterScroll } from "./typewriterScroll";
import { readDevicePreferences } from "../preferences/devicePreferences";
import type { SlashMenuController } from "./slashMenuController";
import type { BlockMenuController } from "./blockMenuController";
import { PlainTextPaste } from "./plainTextPaste";
import { EmptyListItemBackspace } from "./emptyListItemBackspace";
import { PasteUndoStep } from "./pasteUndoStep";

// よく使われる言語（highlight.js の common の組）だけを入れる。言語の指定が無いコードは中身から推す。
const codeHighlighter = createLowlight(common);

// 幅を決めていない列と、ドラッグで縮められる列の、一番狭い幅（px）。1〜2 文字が入る幅にする。
export const TABLE_CELL_MIN_WIDTH = 72;
// 列の境目をつかめる幅（px。境目の左右それぞれ）。既定の 5px では、マウスを境目にぴったり合わせないとつかめなかった。
const TABLE_RESIZE_HANDLE_WIDTH = 8;

function taskCheckboxLabel(taskItem: ProseMirrorNode): string {
  const text = taskItem.firstChild?.textContent ?? "";
  return text === "" ? translate("editor.taskCheckboxLabelEmpty") : translate("editor.taskCheckboxLabel", { text });
}

// 文書の形（ノードと書式）を決める機能。エディタのほか、Markdown との変換（ui/markdown）でも使う。
export function documentExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [...HEADING_LEVELS] },
      link: { openOnClick: false, autolink: true },
      // コードの色付けつきのもの（CodeBlockLowlight）に置き換える。ノード名は同じ codeBlock。
      codeBlock: false,
      // 取り消しは Collaboration が持つ（自分の変更だけを取り消し、ほかのデバイスの変更は残す）。
      undoRedo: false,
    }),
    TaskList,
    // チェックボックスの読み上げの名前は、画面の言語で、その項目の行の文字だけにする（既定は英語で、子の項目の文字まで入る）。
    TaskItem.configure({ nested: true, a11y: { checkboxLabel: taskCheckboxLabel } }),
    // コードの中の Tab と Shift+Tab は、行の字下げを足す・減らす（コードを書くエディタと同じ）。
    CodeBlockLowlight.configure({ lowlight: codeHighlighter, enableTabIndentation: true }),
    // 列の境目をドラッグして幅を変えられる。スマホの幅では表が画面をはみ出すので、包んだ要素（tableWrapper）の中で横に送る。
    // セルは、背景色を持てるもの（ColoredTableCell・ColoredTableHeader）に置き換える。ノード名は同じ。
    TableKit.configure({ table: { resizable: true, renderWrapper: true, cellMinWidth: TABLE_CELL_MIN_WIDTH, handleWidth: TABLE_RESIZE_HANDLE_WIDTH }, tableCell: false, tableHeader: false }),
    ColoredTableCell,
    ColoredTableHeader,
    Highlight,
    TextColor,
    Folding,
    BlockIds,
    Callout,
    NoteQuery,
    InlineMath,
    BlockMath,
    Columns,
    Column,
    FootnoteReference,
    Embed,
    Drawing,
    DrawingStrokeNode,
    AttachmentImage,
    AttachmentFile,
    NoteLink,
    BlockEmbed,
  ];
}

type EditorExtensionsInput = {
  body: Y.XmlFragment;
  slashMenuController: SlashMenuController;
  blockMenuController: BlockMenuController;
  // 本文の先頭から題の欄へカーソルを移す。移したら true（題の欄が出ていなければ false）。
  moveToTitle: () => boolean;
};

export function createEditorExtensions({ body, slashMenuController, blockMenuController, moveToTitle }: EditorExtensionsInput) {
  return [
    ...documentExtensions(),
    SlashCommands.configure({ controller: slashMenuController }),
    MarkdownShortcutUndo,
    JapaneseMarkdownShortcuts,
    KeepTabInEditor,
    SelectedBlockTyping,
    BlockStartBackspace,
    EmptyListItemBackspace,
    TableBoundaryKeys,
    TitleBodyNavigation.configure({ moveToTitle }),
    TaskItemKeys,
    TaskCheckHapticFeedback,
    SelectAllInSteps,
    FoldedBlockKeys,
    DueMarks,
    TableShortcuts,
    TableRowFilterExtension,
    MermaidDiagrams,
    BlockDragHandle.configure({ blockMenu: blockMenuController }),
    Zoom,
    ZoomOutOnEscape,
    BlockKeys,
    DateTimeShortcuts,
    TypewriterScroll.configure({ isEnabled: () => readDevicePreferences().typewriterMode }),
    SearchHighlight,
    PlainTextPaste,
    PasteUndoStep,
    // メモのツール（アプリ内の AI）が書いた本文も、エディタの取り消しで戻せるようにする。
    Collaboration.configure({ fragment: body, yUndoOptions: { trackedOrigins: [NOTE_TOOL_ORIGIN] } }),
    Placeholder.configure({ placeholder: translate("editor.bodyPlaceholder") }),
  ];
}
