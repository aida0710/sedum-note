// 添付した文字のファイルの中身を、プレビューに出す文字列にする。

// プレビューに出す、先頭からの大きさの上限。大きなログや CSV を丸ごと画面に出すと、本文の入力まで重くなる。
export const MAX_TEXT_PREVIEW_BYTES = 256 * 1024;

export type TextPreview = {
  text: string;
  // 上限で切ったか（続きがあるか）。
  truncated: boolean;
};

// UTF-8 として読めなければ、Shift_JIS として読む（Windows のメモ帳や Excel で作った、古い形式の日本語のファイル）。
export function decodeTextPreview(bytes: Uint8Array): TextPreview {
  const truncated = bytes.length > MAX_TEXT_PREVIEW_BYTES;
  const shown = truncated ? bytes.subarray(0, MAX_TEXT_PREVIEW_BYTES) : bytes;
  // stream: 上限で切った所が文字の途中でも、そこまでの文字を読む（途中の文字は捨てる）。
  const decodeOptions = { stream: truncated };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(shown, decodeOptions), truncated };
  } catch {
    return { text: new TextDecoder("shift_jis").decode(shown, decodeOptions), truncated };
  }
}
