// 取り込むテキストのファイルを文字にする。UTF-8 として読めなければ、日本語の古い文字コード（Shift_JIS、EUC-JP）として読む。
// Windows のメモ帳や古いエディタで保存した .md は Shift_JIS のことがあり、UTF-8 として読むと全部が文字化けする。

// 順に試す文字コード。UTF-8 は、正しい UTF-8 でなければ必ず失敗するので、最初に試せば取り違えない。
// Shift_JIS と EUC-JP は互いに読めてしまうことがあるので、Windows で多い Shift_JIS を先にする。
const CANDIDATE_ENCODINGS = ["utf-8", "shift_jis", "euc-jp"];

export function decodeImportedText(bytes: Uint8Array): string {
  for (const encoding of CANDIDATE_ENCODINGS) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      // この文字コードではない。次を試す。
    }
  }
  // どれでも読めないファイルは、読める所だけを UTF-8 として出す。
  return new TextDecoder().decode(bytes);
}
