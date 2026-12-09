// 本文に添付した、写真以外のファイルのノード。文書には添付の ID・名前・大きさだけを入れ、
// 中身は添付（blobs/<id>）として別に暗号化して置く。押すと復号して保存する。PDF と文字のファイルは、その場でプレビューを開ける。音声と動画は、その場で再生できる（attachmentPreviewKind.ts）。
// 右クリック（指で押す端末では長押し）で、保存・名前の変更・削除のメニューを開く（AttachmentMenu.tsx）。

import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import { Download, Eye, FileText, type LucideIcon, PencilLine, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { ATTACHMENT_FILE_NODE } from "../../core/notes/bodyText";
import { type MessageKey, translate } from "../i18n/translate";
import { formatByteSize } from "../shared/formatByteSize";
import { ProgressStatus } from "../shared/ProgressStatus";
import { AttachmentMenu, useAttachmentMenuPoint } from "./AttachmentMenu";
import { AttachmentMediaPlayer } from "./AttachmentMediaPlayer";
import { type AttachmentPreviewKind, attachmentPreviewKindOf } from "./attachmentPreviewKind";
import { AttachmentTextPreview } from "./AttachmentTextPreview";
import { PdfPreview } from "./PdfPreview";
import { useAttachmentRename } from "./useAttachmentRename";
import { useAttachmentSave } from "./useAttachmentSave";
import { ICON_SIZE } from "../shared/iconSizes";

export type AttachmentFileAttributes = { attachmentId: string; fileName: string; mimeType: string; byteLength: number };

// メモの中で見られる添付の、開くボタンの名前とアイコン。
const PREVIEW_BUTTONS: Record<AttachmentPreviewKind, { label: MessageKey; Icon: LucideIcon }> = {
  pdf: { label: "editor.pdfPreview", Icon: Eye },
  text: { label: "editor.pdfPreview", Icon: Eye },
  audio: { label: "editor.playAudio", Icon: Play },
  video: { label: "editor.playVideo", Icon: Play },
};

function AttachmentPreview({ kind, attributes }: { kind: AttachmentPreviewKind; attributes: AttachmentFileAttributes }) {
  if (kind === "pdf") {
    return <PdfPreview attachmentId={attributes.attachmentId} />;
  }
  if (kind === "text") {
    return <AttachmentTextPreview attachmentId={attributes.attachmentId} />;
  }
  return <AttachmentMediaPlayer kind={kind} attachmentId={attributes.attachmentId} mimeType={attributes.mimeType} />;
}

function AttachmentFileView({ node, editor, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const attributes = node.attrs as AttachmentFileAttributes;
  const save = useAttachmentSave(attributes);
  const previewKind = attachmentPreviewKindOf(attributes);
  const previewButton = previewKind === null ? null : PREVIEW_BUTTONS[previewKind];
  // 開いているプレビューは、添付ごとに覚える（本文の同じ位置のファイルが別の添付に入れ替わったときに、開いたままにしない）。
  const [previewedAttachmentId, setPreviewedAttachmentId] = useState<string | null>(null);
  const previewShown = previewedAttachmentId === attributes.attachmentId;
  const setPreviewShown = (shown: boolean) => setPreviewedAttachmentId(shown ? attributes.attachmentId : null);
  const menu = useAttachmentMenuPoint();
  const rename = useAttachmentRename({ fileName: attributes.fileName, onRename: (fileName) => updateAttributes({ fileName }) });
  // 名前の変更と削除は、本文を書き換えられるときだけ出す（ゴミ箱のメモと、ブロックの埋め込みの中では出さない）。
  const menuItemGroups = [
    [{ label: translate("editor.saveAttachment"), Icon: Download, onSelect: () => void save.run() }],
    editor.isEditable ? [{ label: translate("editor.renameAttachment"), Icon: PencilLine, onSelect: () => void rename() }] : [],
    editor.isEditable ? [{ label: translate("common.delete"), Icon: Trash2, onSelect: deleteNode, danger: true }] : [],
  ];
  return (
    <NodeViewWrapper className={`attachment-file${previewShown ? " with-preview" : ""}`} data-drag-handle onContextMenu={menu.openAt}>
      {menu.point !== null && <AttachmentMenu point={menu.point} itemGroups={menuItemGroups} onClose={menu.close} />}
      <FileText size={ICON_SIZE.large} className="attachment-file-icon" />
      <span className="attachment-file-name">{attributes.fileName}</span>
      {save.busy
        ? <ProgressStatus label={translate("editor.fileSaving")} progress={null} />
        : <span className="attachment-file-size">{save.errorMessage ?? formatByteSize(attributes.byteLength)}</span>}
      <button type="button" className="icon-button" disabled={save.busy} aria-label={translate("editor.saveFile", { name: attributes.fileName })}
        onClick={() => void save.run()}>
        <Download size={ICON_SIZE.button} />
      </button>
      {previewButton && (
        <button type="button" className="icon-button" aria-pressed={previewShown} aria-label={translate(previewButton.label, { name: attributes.fileName })}
          onClick={() => setPreviewShown(!previewShown)}>
          <previewButton.Icon size={ICON_SIZE.button} />
        </button>
      )}
      {previewKind !== null && previewShown && <AttachmentPreview kind={previewKind} attributes={attributes} />}
    </NodeViewWrapper>
  );
}

export const AttachmentFile = Node.create({
  name: ATTACHMENT_FILE_NODE,
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      attachmentId: { default: null },
      fileName: { default: "" },
      mimeType: { default: "application/octet-stream" },
      byteLength: { default: 0 },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-attachment-file-id]", getAttrs: (element) => ({ attachmentId: element.getAttribute("data-attachment-file-id") }) }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-attachment-file-id": HTMLAttributes.attachmentId })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(AttachmentFileView);
  },
});
