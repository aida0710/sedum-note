// 本文の添付（写真・ファイル）を復号して、利用者の選んだ場所に保存するボタンの状態。

import { useContext, useEffect } from "react";
import { translate } from "../i18n/translate";
import { UserFacingError } from "../i18n/userFacingError";
import { saveFile } from "../platform/saveFile";
import { useToast } from "../shared/ToastProvider";
import { type AsyncAction, useAsyncAction } from "../shared/useAsyncAction";
import { AttachmentReaderContext } from "./attachmentReader";
import { attachmentSaveName } from "./attachmentSaveName";

export type AttachmentToSave = { attachmentId: string; fileName: string; mimeType: string };

export function useAttachmentSave(attachment: AttachmentToSave): AsyncAction<void> {
  const readAttachment = useContext(AttachmentReaderContext);
  return useAsyncAction(async () => {
    const bytes = await readAttachment(attachment.attachmentId);
    if (bytes === null) {
      throw new UserFacingError(translate("editor.fileMissing"));
    }
    await saveFile({ suggestedName: attachmentSaveName(attachment), parts: [bytes], mimeType: attachment.mimeType });
  });
}

// 失敗の文を出す場所の無い所（写真の枠、写真を大きく出すダイアログ）で使う。失敗を、画面の下の知らせに出す。
export function useAttachmentSaveWithToast(attachment: AttachmentToSave): AsyncAction<void> {
  const save = useAttachmentSave(attachment);
  const showToast = useToast();
  useEffect(() => {
    if (save.errorMessage !== null) {
      showToast({ message: save.errorMessage });
    }
  }, [save.errorMessage, showToast]);
  return save;
}
