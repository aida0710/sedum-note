import { describe, expect, it } from "vitest";
import { findFirstFoldedWord, foldForSearch, foldWithPositions } from "./searchTextFolding";

describe("foldForSearch", () => {
  it("全角と半角、大文字と小文字を同じ文字にそろえる", () => {
    expect(foldForSearch("ＡＢＣ１２３")).toBe("abc123");
    expect(foldForSearch("ﾒﾓ")).toBe("めも");
    expect(foldForSearch("ｶﾞｲﾄﾞ")).toBe("がいど");
    expect(foldForSearch("Sedum")).toBe("sedum");
  });

  it("ひらがなとカタカナを同じ文字にそろえる。半角カナもそろう", () => {
    expect(foldForSearch("めも")).toBe(foldForSearch("メモ"));
    expect(foldForSearch("ﾒﾓ")).toBe(foldForSearch("めも"));
    expect(foldForSearch("ヴァイオリン")).toBe("ゔぁいおりん");
    // 長音の「ー」と、1 文字のひらがなが無い「ヷ」は、そのまま。
    expect(foldForSearch("ノートヷ")).toBe("のーとヷ");
  });
});

describe("foldWithPositions", () => {
  it("まとまりごとにそろえた結果は、全体をそろえた結果と同じになる", () => {
    for (const text of ["ｶﾞｲﾄﾞ ＡＢＣ", "がき", "㍍と㌔", "Ａ-1 ﾊﾟﾝ", "😀ＯＫ"]) {
      expect(foldWithPositions(text).text).toBe(foldForSearch(text));
    }
  });
});

describe("findFirstFoldedWord", () => {
  it("半角で打った言葉が、全角で書いた所に当たり、元の文字の範囲を返す", () => {
    expect(findFirstFoldedWord("型番はＡＢＣ－１２３です", [foldForSearch("abc")])).toEqual({ index: 3, length: 3 });
  });

  it("半角カナの濁点は前の文字とまとめて、元の 2 文字の範囲を返す", () => {
    const text = "旅行ｶﾞｲﾄﾞを読む";
    const range = findFirstFoldedWord(text, [foldForSearch("ガイド")]);
    expect(range).toEqual({ index: 2, length: 5 });
    expect(text.slice(range!.index, range!.index + range!.length)).toBe("ｶﾞｲﾄﾞ");
  });

  it("1 文字が何文字にもなる字の途中で当たったら、その字の全体を範囲にする", () => {
    expect(findFirstFoldedWord("長さ5㍍", [foldForSearch("メー")])).toEqual({ index: 3, length: 1 });
  });

  it("いくつかの言葉のうち、先に出てくる方の範囲を返す", () => {
    expect(findFirstFoldedWord("りんごとミカン", ["みかん", "ごと"])).toEqual({ index: 2, length: 2 });
  });

  it("当たらない・言葉が空なら null", () => {
    expect(findFirstFoldedWord("メモ", [foldForSearch("ノート")])).toBeNull();
    expect(findFirstFoldedWord("メモ", [""])).toBeNull();
  });
});
