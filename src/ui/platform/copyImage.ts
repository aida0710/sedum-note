// 写真を、ほかのアプリに貼り付けられる形でクリップボードに置く。
//
// クリップボードに置ける写真の形式は、どのブラウザ・WebView でも PNG だけなので、ほかの形式は PNG に直してから置く
// （動く GIF は、最初のこまだけになる）。

// この環境で、写真をクリップボードに置けるか。
export function canCopyImages(): boolean {
  return typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function";
}

const PNG_MIME_TYPE = "image/png";

async function toPngBlob(image: Blob): Promise<Blob> {
  if (image.type === PNG_MIME_TYPE) {
    return image;
  }
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, PNG_MIME_TYPE));
    if (png === null) {
      throw new Error("the image could not be converted to PNG");
    }
    return png;
  } finally {
    bitmap.close();
  }
}

// readImage は、写真を読む処理（復号など）。ボタンを押した操作の中で呼ぶこと。
// 読み終わるのを待ってから write を呼ぶと、WebKit は「利用者の操作ではない」と見て断るので、読む前に write を呼び、
// 中身はあとから渡す（ClipboardItem に Promise を渡す）。
export async function copyImageToClipboard(readImage: () => Promise<Blob>): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ [PNG_MIME_TYPE]: readImage().then(toPngBlob) })]);
}
