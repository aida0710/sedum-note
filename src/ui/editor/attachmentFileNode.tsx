// 本文に添付した、写真以外のファイルのノード。文書には添付の ID・名前・大きさだけを入れ、
// 中身は添付（blobs/<id>）として別に暗号化して置く。押すと復号して保存する。PDF は、その場でプレビューを開ける。音声は、その場で再生できる。
// 右クリック（指で押す端末では長押し）で、保存・名前の変更・削除のメニューを開く（AttachmentMenu.tsx）。

import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import { Download, Eye, FileText, PencilLine, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { ATTACHMENT_FILE_NODE } from "../../core/notes/bodyText";
import { translate } from "../i18n/translate";
import { formatByteSize } from "../shared/formatByteSize";
import { ProgressStatus } from "../shared/ProgressStatus";
import { useAttachmentUrl } from "./attachmentReader";
import { AttachmentMenu, useAttachmentMenuPoint } from "./AttachmentMenu";
import { AttachmentUnavailable } from "./AttachmentUnavailable";
import { PdfPreview } from "./PdfPreview";
import { useAttachmentRename } from "./useAttachmentRename";
import { useAttachmentSave } from "./useAttachmentSave";
import { ICON_SIZE } from "../shared/iconSizes";

const PDF_MIME_TYPE = "application/pdf";
const AUDIO_MIME_PREFIX = "audio/";

export type AttachmentFileAttributes = { attachmentId: string; fileName: string; mimeType: string; byteLength: number };

// 添付した音声を、その場で再生する。開いたときに復号して、再生を始める。読み込んでいる間と、読めなかったときは、そう出す。
function AttachmentAudioPlayer({ attachmentId, mimeType }: { attachmentId: string; mimeType: string }) {
  const audio = useAttachmentUrl(attachmentId, mimeType);
  if (audio.state === "unavailable") {
    return <AttachmentUnavailable reason={audio.reason} onReload={audio.reload} className="attachment-audio" />;
  }
  if (audio.state === "loading") {
    return <div className="attachment-audio hint" role="status">{translate("editor.audioLoading")}</div>;
  }
  return <audio className="attachment-audio" src={audio.url} controls autoPlay />;
}

function AttachmentFileView({ node, editor, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const attributes = node.attrs as AttachmentFileAttributes;
  const save = useAttachmentSave(attributes);
  const isPdf = attributes.mimeType === PDF_MIME_TYPE;
  const isAudio = attributes.mimeType.startsWith(AUDIO_MIME_PREFIX);
  const [playerShown, setPlayerShown] = useState(false);
  const [previewShown, setPreviewShown] = useState(false);
  const menu = useAttachmentMenuPoint();
  const rename = useAttachmentRename({ fileName: attributes.fileName, onRename: (fileName) => updateAttributes({ fileName }) });
  // 名前の変更と削除は、本文を書き換えられるときだけ出す（ゴミ箱のメモと、ブロックの埋め込みの中では出さない）。
  const menuItemGroups = [
    [{ label: translate("editor.saveAttachment"), Icon: Download, onSelect: () => void save.run() }],
    editor.isEditable ? [{ label: translate("editor.renameAttachment"), Icon: PencilLine, onSelect: () => void rename() }] : [],
    editor.isEditable ? [{ label: translate("common.delete"), Icon: Trash2, onSelect: deleteNode, danger: true }] : [],
  ];
  return (
    <NodeViewWrapper className={`attachment-file${previewShown || playerShown ? " with-preview" : ""}`} data-drag-handle onContextMenu={menu.openAt}>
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
      {isPdf && (
        <button type="button" className="icon-button" aria-pressed={previewShown} aria-label={translate("editor.pdfPreview", { name: attributes.fileName })}
          onClick={() => setPreviewShown(!previewShown)}>
          <Eye size={ICON_SIZE.button} />
        </button>
      )}
      {isAudio && (
        <button type="button" className="icon-button" aria-pressed={playerShown} aria-label={translate("editor.playAudio", { name: attributes.fileName })}
          onClick={() => setPlayerShown(!playerShown)}>
          <Play size={ICON_SIZE.button} />
        </button>
      )}
      {isPdf && previewShown && <PdfPreview attachmentId={attributes.attachmentId} />}
      {isAudio && playerShown && <AttachmentAudioPlayer attachmentId={attributes.attachmentId} mimeType={attributes.mimeType} />}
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
