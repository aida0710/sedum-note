// PDF を読む部品（pdf.js）。大きいので、最初に PDF を読むときにだけ読み込む。

export type PdfLibrary = typeof import("pdfjs-dist");

let loadingLibrary: Promise<PdfLibrary> | null = null;

export function loadPdfLibrary(): Promise<PdfLibrary> {
  loadingLibrary ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([library, worker]) => {
    // ページを読む処理は、画面を止めないように別のスレッド（worker）で動く。アプリと一緒に配るファイルを使う。
    library.GlobalWorkerOptions.workerSrc = worker.default;
    return library;
  });
  return loadingLibrary;
}

// 全部のページの文字を、ページの間を空けてつなげる。画像だけのページ（スキャンしたものなど）には、文字が無い。
export async function pdfText(bytes: Uint8Array): Promise<string> {
  const library = await loadPdfLibrary();
  // pdf.js は渡したバイト列を worker へ移すので、元のバイト列を壊さないように写しを渡す。
  const loadingTask = library.getDocument({ data: bytes.slice() });
  try {
    const document = await loadingTask.promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const { items } = await (await document.getPage(pageNumber)).getTextContent();
      pages.push(items.map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : "")).join("").trim());
    }
    return pages.join("\n\n").trim();
  } finally {
    await loadingTask.destroy();
  }
}
