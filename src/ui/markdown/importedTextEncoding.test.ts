import { describe, expect, it } from "vitest";
import { decodeImportedText } from "./importedTextEncoding";

describe("取り込むテキストの文字コード", () => {
  it("UTF-8 のファイルは、そのまま読む（先頭の BOM は除く）", () => {
    expect(decodeImportedText(new TextEncoder().encode("日本語のメモ"))).toBe("日本語のメモ");
    expect(decodeImportedText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("a");
  });

  it("Shift_JIS のファイルは、文字化けさせずに読む", () => {
    // 「日本語」の Shift_JIS。
    expect(decodeImportedText(new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]))).toBe("日本語");
  });

  it("EUC-JP のファイルは、文字化けさせずに読む", () => {
    // 「日本語」の EUC-JP。Shift_JIS としては読めない並び。
    expect(decodeImportedText(new Uint8Array([0xc6, 0xfc, 0xcb, 0xdc, 0xb8, 0xec]))).toBe("日本語");
  });
});
