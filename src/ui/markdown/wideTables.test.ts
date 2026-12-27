import { describe, expect, it } from "vitest";
import { type MarkdownImportContext, markdownToBodyBlocks } from "./markdownDocument";

const importContext: MarkdownImportContext = { attachFile: async () => null, noteExists: () => false };

async function cellTextsOf(markdown: string): Promise<string[][]> {
  const [table] = await markdownToBodyBlocks(markdown, importContext, "keep");
  return (table?.content ?? []).map((row) => (row.content ?? []).map((cell) => cell.content?.[0]?.content?.map((node) => node.text).join("") ?? ""));
}

describe("見出しより列の多い表の読み込み", () => {
  it("はみ出したセルを残し、見出しに空の列を足す", async () => {
    expect(await cellTextsOf("| 名前 | 値 |\n| --- | --- |\n| a | 1 | メモ |\n| b | 2 |\n")).toEqual([["名前", "値", ""], ["a", "1", "メモ"], ["b", "2", ""]]);
  });

  it("両端の「|」を省いた表でも、はみ出したセルを残す", async () => {
    expect(await cellTextsOf("名前 | 値\n--- | ---\na | 1 | メモ\n")).toEqual([["名前", "値", ""], ["a", "1", "メモ"]]);
  });

  it("エスケープした「\\|」とコードの中の「|」は、列の区切りに数えない", async () => {
    expect(await cellTextsOf("| 名前 | 値 |\n| --- | --- |\n| a \\| b | `x | y` |\n")).toEqual([["名前", "値"], ["a | b", "x | y"]]);
  });

  it("表のあとに続く段落は、表に入れない", async () => {
    const blocks = await markdownToBodyBlocks("| 名前 |\n| --- |\n| a | b |\n\n続きの文\n", importContext, "keep");
    expect(blocks.map(({ type }) => type)).toEqual(["table", "paragraph"]);
  });
});
