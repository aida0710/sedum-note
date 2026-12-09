// 本文の添付（写真・ファイル）の名前を、入力のダイアログで変える。

import { translate } from "../i18n/translate";
import { useDialogs } from "../shared/DialogProvider";
import { attachmentNameProblem, renamedAttachmentName } from "./attachmentRename";

type AttachmentRenameInput = { fileName: string; onRename: (fileName: string) => void };

// 返した関数を呼ぶと、名前を聞く。決めたら onRename に新しい名前を渡す（やめたとき・変わらないときは呼ばない）。
export function useAttachmentRename({ fileName, onRename }: AttachmentRenameInput): () => Promise<void> {
  const dialogs = useDialogs();
  return async () => {
    const typedName = await dialogs.prompt({
      title: translate("editor.renameAttachment"),
      message: translate("editor.attachmentNameLabel"),
      confirmLabel: translate("common.apply"),
      initialValue: fileName,
      findProblem: (value) => {
        const problem = attachmentNameProblem(value);
        return problem === null ? null : translate(problem);
      },
    });
    if (typedName === null) {
      return;
    }
    const renamed = renamedAttachmentName({ currentName: fileName, typedName });
    if (renamed !== fileName) {
      onRename(renamed);
    }
  };
}
