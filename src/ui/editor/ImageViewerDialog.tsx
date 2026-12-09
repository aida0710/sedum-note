// 本文に貼った写真を、画面いっぱいに大きく出すダイアログ。
// 最初は画面に収まる大きさで出す。画面より大きい写真は、押すと原寸になり（スクロールで見る）、もう一度押すと戻る。
// 写真の外を押すか、閉じるボタンか、Escape で閉じる。

import { X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { translate } from "../i18n/translate";
import { ICON_SIZE } from "../shared/iconSizes";
import { ModalDialog } from "../shared/ModalDialog";

type ImageViewerDialogProps = { imageUrl: string; fileName: string; onClose: () => void };

export function ImageViewerDialog({ imageUrl, fileName, onClose }: ImageViewerDialogProps) {
  const [showsActualSize, setShowsActualSize] = useState(false);
  // 画面に収めると縮む写真か。縮まない写真は、原寸にしても変わらないので、切り替えを付けない。
  const [isLargerThanScreen, setIsLargerThanScreen] = useState(false);
  const sizeToggleLabel = translate(showsActualSize ? "editor.imageFitToScreen" : "editor.imageActualSize");
  // 本文の中に置くと、本文の幅や変形の影響を受け、キーの操作が本文にも届くので、画面の直下に出す。
  return createPortal(
    <ModalDialog label={translate("editor.enlargeImage", { name: fileName })} className={`image-viewer${showsActualSize ? " actual-size" : ""}`} onClose={onClose}>
      <button type="button" className="image-viewer-close" aria-label={translate("common.close")} title={translate("common.close")} onClick={onClose}>
        <X size={ICON_SIZE.button} />
      </button>
      <div className="image-viewer-stage" onClick={(event) => event.target === event.currentTarget && onClose()}>
        <img src={imageUrl} alt={fileName} draggable={false}
          className={isLargerThanScreen ? "can-toggle-size" : undefined}
          title={isLargerThanScreen ? sizeToggleLabel : undefined}
          onLoad={(event) => setIsLargerThanScreen(event.currentTarget.naturalWidth > event.currentTarget.clientWidth)}
          onClick={() => isLargerThanScreen && setShowsActualSize(!showsActualSize)} />
      </div>
    </ModalDialog>,
    document.body,
  );
}
