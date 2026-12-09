// 選んだ・貼り付けた・落としたファイルを、暗号化した添付にして本文へ入れる。
// 画像は本文に表示し、それ以外は名前と大きさの出るファイルとして入れる。

import { NodeSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { ATTACHMENT_FILE_NODE, ATTACHMENT_IMAGE_NODE } from "../../core/notes/bodyText";
import type { NoteRepository } from "../../core/notes/noteRepository";
import type { ReportProgress } from "../../core/progress/taskProgress";
import { translate } from "../i18n/translate";
import { UserFacingError } from "../i18n/userFacingError";
import { formatByteSize } from "../shared/formatByteSize";
import { reduceImageFile } from "./reduceImage";

// 添付 1 件の上限。添付は 1 件を丸ごとメモリに載せて暗号化し、1 回の PUT で送るので、
// スマホの WebView でも扱える大きさに抑える。
export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;

type AttachFilesInput = {
  files: File[];
  // 写真を小さくしてから添付するか。
  reduceImages: boolean;
  editor: Editor;
  repository: NoteRepository;
  // 添付し終えたファイルの数を渡す（大きな動画や PDF は、暗号化に数秒かかる）。
  reportProgress?: ReportProgress;
};

export async function attachFiles({ files, reduceImages, editor, repository, reportProgress }: AttachFilesInput): Promise<void> {
  for (const [index, pickedFile] of files.entries()) {
    reportProgress?.({ done: index, total: files.length });
    const file = reduceImages ? await reduceImageFile(pickedFile) : pickedFile;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new UserFacingError(translate("editor.fileTooLarge", { name: file.name, limit: formatByteSize(MAX_ATTACHMENT_BYTES) }));
    }
    const mimeType = file.type || "application/octet-stream";
    const reference = await repository.storeAttachment({ bytes: new Uint8Array(await file.arrayBuffer()), mimeType, fileName: file.name });
    const attributes = { attachmentId: reference.id, fileName: reference.fileName, mimeType, byteLength: file.size };
    const type = mimeType.startsWith("image/") ? ATTACHMENT_IMAGE_NODE : ATTACHMENT_FILE_NODE;
    // 添付だけを入れると添付が選ばれたままになり、続けて打つ文字や書式のボタンが
    // 効かない。後ろに空の段落を足して、そこへ移る。本文にカーソルが無いとき
    // （スマホでファイルの選択画面から戻ったときなど）は、先頭ではなく末尾に入れる。
    // ブロックを選んでいるとき（添付のボタンを押した直後など）は、そのブロックを置き換えずに、すぐ下に入れる。
    const content = [{ type, attrs: attributes }, { type: "paragraph" }];
    const selectedBlockEnd = endOfSelectedBlock(editor);
    if (selectedBlockEnd !== null) {
      editor.chain().focus().insertContentAt(selectedBlockEnd, content).run();
    } else {
      editor.chain().focus(editor.isFocused ? undefined : "end").insertContent(content).run();
    }
  }
}

// ブロック（写真・ファイル・区切り線など）を選んでいれば、その終わりの位置。選んでいなければ null。
function endOfSelectedBlock(editor: Editor): number | null {
  const { selection } = editor.state;
  return selection instanceof NodeSelection && selection.node.isBlock ? selection.to : null;
}
