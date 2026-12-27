// 試験で添付する、2 ページの最小の PDF。ページの文字は ASCII だけ。相互参照の表は付けていない（読む側が作り直す）。

export function twoPagePdf([firstPageText, secondPageText]: [string, string] = ["", ""]): Buffer {
  const page = (contentsObject: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 7 0 R >> >> /Contents ${contentsObject} 0 R >>`;
  const contents = (text: string) => {
    const drawing = `BT /F1 18 Tf 20 100 Td (${text}) Tj ET`;
    return `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`;
  };
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    page(5),
    page(6),
    contents(firstPageText),
    contents(secondPageText),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ].map((object, index) => `${index + 1} 0 obj\n${object}\nendobj`);
  return Buffer.from(`%PDF-1.4\n${objects.join("\n")}\ntrailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF\n`, "latin1");
}
