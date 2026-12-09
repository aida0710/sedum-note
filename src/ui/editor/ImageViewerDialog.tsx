// 本文に貼った写真を、画面いっぱいに大きく出すダイアログ。
// 最初は画面に収まる大きさで出す。画面より大きい写真は、押すと原寸になり（押した所を中心に、スクロールで見る）、もう一度押すと戻る。
// 指 2 本のピンチと、Ctrl＋ホイールでも、その場所を中心に拡大・縮小できる（imageZoomGestures.ts）。
// 本文に写真が複数あれば、左右のボタンか ← → で前後の写真へ送れる。上のボタンで、出している写真を保存できる。
// 写真の外を押すか、閉じるボタンか、Escape で閉じる。

import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { type MouseEvent as ReactMouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { translate } from "../i18n/translate";
import { ICON_SIZE } from "../shared/iconSizes";
import { ModalDialog } from "../shared/ModalDialog";
import { useAttachmentUrl } from "./attachmentReader";
import { attachmentSaveName } from "./attachmentSaveName";
import { AttachmentUnavailable } from "./AttachmentUnavailable";
import { listenForZoomGestures, type ZoomChange } from "./imageZoomGestures";
import { type AttachmentToSave, useAttachmentSaveWithToast } from "./useAttachmentSave";

type ImageViewerDialogProps = {
  // 送って回る写真の並び（開いた時点の、本文の上からの順）。
  images: AttachmentToSave[];
  initialIndex: number;
  onClose: () => void;
};

// 拡大している写真の幅（px）と、拡大の中心。中心は、写真の中での割合と、台の中での位置（px）で持ち、
// 幅を変えたあとも、同じ所が指やポインターの下に残るように送る。fitWidth は、画面に収めたときの幅（これより小さくはしない）。
type Zoom = { width: number; fitWidth: number; xFraction: number; yFraction: number; stageX: number; stageY: number };

// ピンチとホイールで拡大できる上限（原寸の何倍までか）。
const MAX_ZOOM_OVER_ACTUAL_SIZE = 3;

export function ImageViewerDialog({ images, initialIndex, onClose }: ImageViewerDialogProps) {
  const [index, setIndex] = useState(initialIndex);
  const shown = images[index] as AttachmentToSave;
  const image = useAttachmentUrl(shown.attachmentId, shown.mimeType);
  const save = useAttachmentSaveWithToast(shown);
  const name = attachmentSaveName(shown);
  // 画面に収めた大きさで出している間は null。
  const [zoom, setShownZoom] = useState<Zoom | null>(null);
  // 最後に決めた拡大（画面に収めたときの幅を、次の操作で読む）。
  const latestZoom = useRef<Zoom | null>(null);
  // ピンチやホイールは、続けて何度も来る。次の操作が、描き直す前の古い写真の幅と位置を読まないよう、決めるたびにその場で描き直す
  // （古い幅に倍率を掛けると指の開きに追いつかず、古い位置から中心を出すと写真がずれる）。
  const setZoom = (next: Zoom | null) => {
    latestZoom.current = next;
    flushSync(() => setShownZoom(next));
  };
  const isZoomed = zoom !== null;
  // 画面に収めると縮む写真か。縮まない写真は、原寸にしても変わらないので、切り替えを付けない。
  const [isLargerThanScreen, setIsLargerThanScreen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  const showImageAt = (nextIndex: number) => {
    setIndex(nextIndex);
    setZoom(null);
    setIsLargerThanScreen(false);
  };
  const hasPrevious = index > 0;
  const hasNext = index < images.length - 1;

  // ← → で前後の写真へ送る。フォーカスがダイアログの枠にあってもボタンにあっても効くよう、画面全体で受ける。
  useEffect(() => {
    const showNeighborByArrowKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && hasPrevious) {
        showImageAt(index - 1);
      } else if (event.key === "ArrowRight" && hasNext) {
        showImageAt(index + 1);
      }
    };
    document.addEventListener("keydown", showNeighborByArrowKey);
    return () => document.removeEventListener("keydown", showNeighborByArrowKey);
  }, [index, hasPrevious, hasNext]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const imageElement = imageRef.current;
    if (zoom === null || !stage || !imageElement) {
      return;
    }
    stage.scrollLeft = zoom.xFraction * imageElement.offsetWidth - zoom.stageX;
    stage.scrollTop = zoom.yFraction * imageElement.offsetHeight - zoom.stageY;
  }, [zoom]);

  // 画面の位置 (clientX, clientY) を中心に、写真の幅を width にする。画面に収めた幅まで戻ったら、収めた表示に戻す。
  const zoomTo = ({ width, clientX, clientY }: { width: number; clientX: number; clientY: number }) => {
    const stage = stageRef.current;
    const imageElement = imageRef.current;
    if (!stage || !imageElement) {
      return;
    }
    const imageBox = imageElement.getBoundingClientRect();
    const stageBox = stage.getBoundingClientRect();
    const fitWidth = latestZoom.current?.fitWidth ?? imageBox.width;
    const maxWidth = Math.max(fitWidth, imageElement.naturalWidth * MAX_ZOOM_OVER_ACTUAL_SIZE);
    const clampedWidth = Math.min(width, maxWidth);
    if (clampedWidth <= fitWidth) {
      setZoom(null);
      return;
    }
    setZoom({
      width: clampedWidth, fitWidth,
      xFraction: (clientX - imageBox.left) / imageBox.width,
      yFraction: (clientY - imageBox.top) / imageBox.height,
      stageX: clientX - stageBox.left,
      stageY: clientY - stageBox.top,
    });
  };
  // 写真が変わるたびに登録し直さないよう、いつも最新の zoomTo を呼ぶ。
  const zoomToRef = useRef(zoomTo);
  zoomToRef.current = zoomTo;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }
    return listenForZoomGestures(stage, ({ ratio, clientX, clientY }: ZoomChange) => {
      const imageElement = imageRef.current;
      if (imageElement) {
        zoomToRef.current({ width: imageElement.getBoundingClientRect().width * ratio, clientX, clientY });
      }
    });
  }, []);

  const toggleActualSize = (event: ReactMouseEvent<HTMLImageElement>) => {
    if (isZoomed) {
      setZoom(null);
    } else if (isLargerThanScreen) {
      zoomTo({ width: event.currentTarget.naturalWidth, clientX: event.clientX, clientY: event.clientY });
    }
  };

  const sizeToggleLabel = translate(isZoomed ? "editor.imageFitToScreen" : "editor.imageActualSize");
  const saveLabel = translate("editor.saveFile", { name });
  // 本文の中に置くと、本文の幅や変形の影響を受け、キーの操作が本文にも届くので、画面の直下に出す。
  return createPortal(
    <ModalDialog label={translate("editor.enlargeImage", { name })} className={`image-viewer${isZoomed ? " zoomed" : ""}`} onClose={onClose}>
      <div className="image-viewer-bar">
        {images.length > 1 && <span className="image-viewer-position">{translate("editor.imagePosition", { current: index + 1, total: images.length })}</span>}
        <button type="button" className="image-viewer-button" disabled={save.busy || image.state !== "ready"} aria-label={saveLabel} title={saveLabel} onClick={() => void save.run()}>
          <Download size={ICON_SIZE.button} />
        </button>
        <button type="button" className="image-viewer-button" aria-label={translate("common.close")} title={translate("common.close")} onClick={onClose}>
          <X size={ICON_SIZE.button} />
        </button>
      </div>
      {hasPrevious && (
        <button type="button" className="image-viewer-button image-viewer-previous" aria-label={translate("editor.previousImage")} title={translate("editor.previousImage")} onClick={() => showImageAt(index - 1)}>
          <ChevronLeft size={ICON_SIZE.touch} />
        </button>
      )}
      {hasNext && (
        <button type="button" className="image-viewer-button image-viewer-next" aria-label={translate("editor.nextImage")} title={translate("editor.nextImage")} onClick={() => showImageAt(index + 1)}>
          <ChevronRight size={ICON_SIZE.touch} />
        </button>
      )}
      <div ref={stageRef} className="image-viewer-stage" onClick={(event) => event.target === event.currentTarget && onClose()}>
        {image.state === "ready" && (
          <img ref={imageRef} key={shown.attachmentId} src={image.url} alt={name} draggable={false}
            className={isLargerThanScreen || isZoomed ? "can-toggle-size" : undefined}
            title={isLargerThanScreen || isZoomed ? sizeToggleLabel : undefined}
            style={isZoomed ? { width: zoom.width } : undefined}
            onLoad={(event) => setIsLargerThanScreen(event.currentTarget.naturalWidth > event.currentTarget.clientWidth)}
            onClick={toggleActualSize} />
        )}
        {image.state === "loading" && <div className="image-viewer-message" role="status">{translate("editor.imageLoading")}</div>}
        {image.state === "unavailable" && <AttachmentUnavailable reason={image.reason} onReload={image.reload} className="image-viewer-message" />}
      </div>
    </ModalDialog>,
    document.body,
  );
}
