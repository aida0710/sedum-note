// 添付した文字のファイルの中身を、文字列にする（メモの中のプレビューと、AI に渡すとき）。

// プレビューに出す、先頭からの大きさの上限。大きなログや CSV を丸ごと画面に出すと、本文の入力まで重くなる。
export const MAX_TEXT_PREVIEW_BYTES = 256 * 1024;

export type TextPreview = {
  text: string;
  // 上限で切ったか（続きがあるか）。
  truncated: boolean;
};

// ファイルの先頭の印（BOM）で分かる、UTF-16 の文字コード。Excel の「Unicode テキスト」や、Windows の古い道具が書く。
function utf16EncodingOf(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return "utf-16le";
  }
  return bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
}

export function decodeTextPreview(bytes: Uint8Array): TextPreview {
  const truncated = bytes.length > MAX_TEXT_PREVIEW_BYTES;
  return { text: decodeTextFile(truncated ? bytes.subarray(0, MAX_TEXT_PREVIEW_BYTES) : bytes, { isCutOff: truncated }), truncated };
}

// 先頭の印が UTF-16 ならそれで読む。そうでなければ UTF-8 として読み、読めなければ Shift_JIS として読む
// （Windows のメモ帳や Excel で作った、古い形式の日本語のファイル）。
// isCutOff: 途中で切ったものなら、切った所が文字の途中でも、そこまでの文字を読む（途中の文字は捨てる）。
export function decodeTextFile(bytes: Uint8Array, { isCutOff }: { isCutOff: boolean } = { isCutOff: false }): string {
  const decodeOptions = { stream: isCutOff };
  const utf16Encoding = utf16EncodingOf(bytes);
  if (utf16Encoding !== null) {
    return new TextDecoder(utf16Encoding).decode(bytes, decodeOptions);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, decodeOptions);
  } catch {
    return new TextDecoder("shift_jis").decode(bytes, decodeOptions);
  }
}
