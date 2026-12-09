// 本文に貼った写真を、クリップボードにコピーする。終わったら・できなかったら、画面の下の知らせに出す。

import { useContext } from "react";
import { translate } from "../i18n/translate";
import { copyImageToClipboard } from "../platform/copyImage";
import { useToast } from "../shared/ToastProvider";
import { AttachmentReaderContext } from "./attachmentReader";

export function useAttachmentImageCopy(image: { attachmentId: string; mimeType: string }): () => Promise<void> {
  const readAttachment = useContext(AttachmentReaderContext);
  const showToast = useToast();
  return async () => {
    try {
      await copyImageToClipboard(async () => {
        const bytes = await readAttachment(image.attachmentId);
        if (bytes === null) {
          throw new Error("the attachment is not on this device");
        }
        return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: image.mimeType });
      });
      showToast({ message: translate("editor.imageCopied") });
    } catch {
      // 読めない写真、PNG に直せない形式（この WebView が読めない HEIC など）、クリップボードを使う許可が無いとき。
      showToast({ message: translate("editor.imageCopyFailed") });
    }
  };
}
