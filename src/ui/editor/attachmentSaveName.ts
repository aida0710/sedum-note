// 添付を保存するときに、保存のダイアログ・ダウンロードへ入れておく名前。

const IMAGE_MIME_PREFIX = "image/";
// 名前の無い写真に付ける名前（拡張子の前）。
const UNNAMED_IMAGE_BASE_NAME = "image";

// 拡張子の無い写真には、種類から拡張子を足す（例: "image/svg+xml" → ".svg"）。拡張子が無いと、OS が写真として開けず、
// Windows の保存のダイアログは種類が「All Files」だけになる。写真以外は種類から拡張子を決められないので、名前のままにする。
export function attachmentSaveName(attachment: { fileName: string; mimeType: string }): string {
  const hasExtension = /\.[A-Za-z0-9]+$/.test(attachment.fileName);
  if (hasExtension || !attachment.mimeType.startsWith(IMAGE_MIME_PREFIX)) {
    return attachment.fileName;
  }
  const extension = attachment.mimeType.slice(IMAGE_MIME_PREFIX.length).split("+")[0];
  return `${attachment.fileName || UNNAMED_IMAGE_BASE_NAME}.${extension}`;
}
