import { describe, expect, it } from "vitest";
import { decodeTextPreview, MAX_TEXT_PREVIEW_BYTES } from "./textPreview";

describe("文字のファイルのプレビュー", () => {
  it("UTF-8 のファイルを、そのまま読む", () => {
    expect(decodeTextPreview(new TextEncoder().encode("議事録\n1. 予算"))).toEqual({ text: "議事録\n1. 予算", truncated: false });
  });

  it("UTF-8 として読めないファイルは、Shift_JIS として読む", () => {
    // 「日本語」の Shift_JIS。
    const shiftJis = new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
    expect(decodeTextPreview(shiftJis)).toEqual({ text: "日本語", truncated: false });
  });

  it("先頭の印（BOM）が UTF-16 のファイルは、UTF-16 として読む", () => {
    // 「日本語」の UTF-16（リトルエンディアンとビッグエンディアン）。
    expect(decodeTextPreview(new Uint8Array([0xff, 0xfe, 0xe5, 0x65, 0x2c, 0x67, 0x9e, 0x8a]))).toEqual({ text: "日本語", truncated: false });
    expect(decodeTextPreview(new Uint8Array([0xfe, 0xff, 0x65, 0xe5, 0x67, 0x2c, 0x8a, 0x9e]))).toEqual({ text: "日本語", truncated: false });
  });

  it("上限より大きいファイルは先頭だけを読み、切った所が文字の途中でも読める", () => {
    // 「あ」は UTF-8 で 3 バイト。上限が 3 の倍数でないので、最後の文字は途中で切れる。
    const bytes = new TextEncoder().encode("あ".repeat(MAX_TEXT_PREVIEW_BYTES));
    const preview = decodeTextPreview(bytes);
    expect(preview.truncated).toBe(true);
    expect(preview.text).toBe("あ".repeat(Math.floor(MAX_TEXT_PREVIEW_BYTES / 3)));
  });
});
