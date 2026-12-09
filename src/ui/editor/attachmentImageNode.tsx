// 本文に貼った写真のノード。文書には添付の ID だけを入れ、画像のバイト列は
// 添付（blobs/<id>）として別に暗号化して置く。
// 下の角の持ち手をドラッグすると幅を変えられる（imageResize.ts）。持ち手をダブルクリックすると、本文の幅に合わせる形に戻る。
// 右クリック（指で押す端末では長押し）で、拡大・保存・コピー・配置・名前の変更・削除のメニューを開く（AttachmentMenu.tsx）。
// 右上のボタンで、写真を画面いっぱいに大きく出す（ImageViewerDialog.tsx。写真のダブルクリックでも出る）、復号した写真をファイルとして保存する。

import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import { AlignCenter, AlignLeft, AlignRight, Copy, Download, type LucideIcon, PencilLine, Trash2, ZoomIn } from "lucide-react";
import { useRef, useState } from "react";
import { ATTACHMENT_IMAGE_NODE } from "../../core/notes/bodyText";
import { type MessageKey, translate } from "../i18n/translate";
import { canCopyImages } from "../platform/copyImage";
import { ICON_SIZE } from "../shared/iconSizes";
import { useAttachmentUrl } from "./attachmentReader";
import { type AttachedImage, attachedImagesIn } from "./attachedImages";
import { AttachmentMenu, useAttachmentMenuPoint } from "./AttachmentMenu";
import { AttachmentUnavailable } from "./AttachmentUnavailable";
import { attachmentSaveName } from "./attachmentSaveName";
import { type ImageAlignment, startImageResize } from "./imageResize";
import { ImageViewerDialog } from "./ImageViewerDialog";
import { useAttachmentImageCopy } from "./useAttachmentImageCopy";
import { useAttachmentRename } from "./useAttachmentRename";
import { useAttachmentSaveWithToast } from "./useAttachmentSave";

// width: 写真の幅（px）。null なら幅を決めず、本文の幅に収まる大きさで出す。
// align: 列の中での写真の位置。文字は写真の横に回り込まない。本文の幅いっぱいの写真では、見た目は変わらない。
export type AttachmentImageAttributes = { attachmentId: string; fileName: string; mimeType: string; width: number | null; align: ImageAlignment };

const ALIGNMENT_ITEMS: Array<{ alignment: ImageAlignment; label: MessageKey; Icon: LucideIcon }> = [
  { alignment: "left", label: "editor.imageAlignLeft", Icon: AlignLeft },
  { alignment: "center", label: "editor.imageAlignCenter", Icon: AlignCenter },
  { alignment: "right", label: "editor.imageAlignRight", Icon: AlignRight },
];

function AttachmentImageView({ node, editor, selected, getPos, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const attributes = node.attrs as AttachmentImageAttributes;
  const image = useAttachmentUrl(attributes.attachmentId, attributes.mimeType);
  const imageElement = useRef<HTMLImageElement>(null);
  const setWidth = (width: number | null) => updateAttributes({ width });
  const save = useAttachmentSaveWithToast(attributes);
  const saveLabel = translate("editor.saveFile", { name: attachmentSaveName(attributes) });
  const enlargeLabel = translate("editor.enlargeImage", { name: attachmentSaveName(attributes) });
  // 大きく出すダイアログに渡す、開いた時点の本文の写真の並びと、この写真の番号。閉じている間は null。
  const [viewedImages, setViewedImages] = useState<{ images: AttachedImage[]; initialIndex: number } | null>(null);
  const openViewer = () => {
    const images = attachedImagesIn(editor.state.doc);
    setViewedImages({ images, initialIndex: Math.max(0, images.findIndex((image) => image.position === getPos())) });
  };
  const menu = useAttachmentMenuPoint();
  const copy = useAttachmentImageCopy(attributes);
  const rename = useAttachmentRename({ fileName: attributes.fileName, onRename: (fileName) => updateAttributes({ fileName }) });
  // 配置・名前の変更・削除は、本文を書き換えられるときだけ出す（ゴミ箱のメモと、ブロックの埋め込みの中では出さない）。
  const menuItemGroups = [
    image.state === "ready" ? [
      { label: translate("editor.enlargeAttachedImage"), Icon: ZoomIn, onSelect: openViewer },
      { label: translate("editor.saveAttachment"), Icon: Download, onSelect: () => void save.run() },
      ...(canCopyImages() ? [{ label: translate("editor.copyImage"), Icon: Copy, onSelect: () => void copy() }] : []),
    ] : [],
    editor.isEditable ? ALIGNMENT_ITEMS.map(({ alignment, label, Icon }) => (
      { label: translate(label), Icon, onSelect: () => updateAttributes({ align: alignment }), checked: alignment === attributes.align }
    )) : [],
    editor.isEditable ? [{ label: translate("editor.renameAttachment"), Icon: PencilLine, onSelect: () => void rename() }] : [],
    editor.isEditable ? [{ label: translate("common.delete"), Icon: Trash2, onSelect: deleteNode, danger: true }] : [],
  ];
  return (
    <NodeViewWrapper className={`attachment-image align-${attributes.align}${image.state === "ready" ? " loaded" : ""}${attributes.width ? " sized" : ""}${selected ? " selected" : ""}`} data-drag-handle onContextMenu={menu.openAt}>
      {menu.point !== null && <AttachmentMenu point={menu.point} itemGroups={menuItemGroups} onClose={menu.close} />}
      {image.state === "ready" && (
        <img ref={imageElement} src={image.url} alt={attributes.fileName} draggable={false} style={attributes.width ? { width: attributes.width } : undefined}
          onDoubleClick={openViewer} />
      )}
      {image.state === "ready" && (
        <div className="image-actions">
          <button type="button" className="image-action-button" aria-label={enlargeLabel} title={enlargeLabel} onClick={openViewer}>
            <ZoomIn size={ICON_SIZE.button} />
          </button>
          <button type="button" className="image-action-button" disabled={save.busy} aria-label={saveLabel} title={saveLabel} onClick={() => void save.run()}>
            <Download size={ICON_SIZE.button} />
          </button>
        </div>
      )}
      {viewedImages !== null && <ImageViewerDialog images={viewedImages.images} initialIndex={viewedImages.initialIndex} onClose={() => setViewedImages(null)} />}
      {image.state === "ready" && editor.isEditable && (
        <button type="button" className="image-resize-handle" aria-label={translate("editor.resizeImage")} title={translate("editor.resizeImage")}
          onPointerDown={(event) => startImageResize(event, { image: imageElement.current, alignment: attributes.align, onCommit: setWidth })}
          onDoubleClick={() => setWidth(null)} />
      )}
      {image.state === "loading" && <div className="placeholder">{translate("editor.imageLoading")}</div>}
      {image.state === "unavailable" && <AttachmentUnavailable reason={image.reason} onReload={image.reload} className="placeholder" />}
      {attributes.fileName && <span className="file-name">{attributes.fileName}</span>}
    </NodeViewWrapper>
  );
}

export const AttachmentImage = Node.create({
  name: ATTACHMENT_IMAGE_NODE,
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      attachmentId: { default: null },
      fileName: { default: "" },
      mimeType: { default: "image/jpeg" },
      // 元のファイルの大きさ。v0.2.0 までに貼った写真には記録が無く、0 になる。
      byteLength: { default: 0 },
      // 写真の幅（px）。データの形の版 15 で足した。
      width: { default: null },
      // 写真の配置。データの形の版 16 で足した。
      align: { default: "center" },
    };
  },
  parseHTML() {
    return [{ tag: "figure[data-attachment-id]", getAttrs: (element) => ({ attachmentId: element.getAttribute("data-attachment-id") }) }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["figure", mergeAttributes({ "data-attachment-id": HTMLAttributes.attachmentId })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(AttachmentImageView);
  },
});
