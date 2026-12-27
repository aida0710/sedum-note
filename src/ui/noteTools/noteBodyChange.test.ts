import type { JSONContent } from "@tiptap/core";
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { documentSchema } from "../editor/documentSchema";
import { type BodyExportContext, bodyToMarkdown, type MarkdownImportContext } from "../markdown/markdownDocument";
import { bodyJsonOf } from "./documentJson";
import { applyBodyChange, createBodyChangeProposal, StaleBodyChangeError } from "./noteBodyChange";

const IMAGE_ID = "a".repeat(32);
const MISSING_NOTE_ID = "0".repeat(32);
// 先のメモが無いもの（リンク・埋め込みは書き出されない）と、写真 1 つだけを扱う、最小の書き出しと読み込み。
const exportContext: BodyExportContext = { attachmentHref: ({ id }) => id, noteTitle: () => null };
const importContext: MarkdownImportContext = {
  attachFile: async (href) => (href === IMAGE_ID ? { attachmentId: IMAGE_ID, fileName: "写真.png", mimeType: "image/png", byteLength: 1 } : null),
  noteExists: () => false,
};

function bodyOf(blocks: JSONContent[]): Y.XmlFragment {
  const body = new Y.Doc().getXmlFragment("body");
  prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: blocks }, body);
  return body;
}

const text = (value: string, marks?: JSONContent["marks"]): JSONContent => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
const paragraph = (...content: Array<string | JSONContent>): JSONContent => ({ type: "paragraph", content: content.map((part) => (typeof part === "string" ? text(part) : part)) });
const cell = (content: string | JSONContent, attrs: JSONContent["attrs"] = {}): JSONContent => ({ type: "tableCell", attrs, content: [content === "" ? { type: "paragraph" } : paragraph(content)] });
const header = (content: string, attrs: JSONContent["attrs"] = {}): JSONContent => ({ ...cell(content, attrs), type: "tableHeader" });
const row = (...cells: JSONContent[]): JSONContent => ({ type: "tableRow", content: cells });
const RED = [{ type: "textColor", attrs: { color: "red" } }];

const blocksOf = (body: Y.XmlFragment) => bodyJsonOf(body).content ?? [];
const elementAt = (parent: Y.XmlFragment, ...path: number[]) => path.reduce<Y.XmlFragment>((element, index) => element.get(index) as Y.XmlElement, parent);

// 書き出した Markdown を直して、本文に戻す（AI がするのと同じ）。
async function editMarkdown(body: Y.XmlFragment, edit: (markdown: string) => string) {
  const proposal = await createBodyChangeProposal({ body, markdown: edit(bodyToMarkdown(body, exportContext)), exportContext, importContext });
  applyBodyChange(body, proposal);
  return proposal;
}

describe("本文の書き換え", () => {
  it("書き出した Markdown をそのまま戻すと、本文は変わらない", async () => {
    const body = bodyOf([
      { type: "heading", attrs: { level: 2, collapsed: true }, content: [text("見出し", RED)] },
      paragraph(text("赤い", RED), "文と snake_case & <b>"),
      { type: "columns", content: [{ type: "column", content: [paragraph("左")] }, { type: "column", content: [{ type: "paragraph" }] }] },
      { type: "table", content: [row(header("名前", { colwidth: [200] }), header("値")), row(cell("a", { colspan: 2, backgroundColor: "yellow" }))] },
      { type: "bulletList", content: [{ type: "listItem", content: [paragraph("項目"), { type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("子", RED))] }] }] }] },
      { type: "callout", attrs: { kind: "tip" }, content: [paragraph("囲み"), { type: "paragraph" }] },
      { type: "attachmentImage", attrs: { attachmentId: IMAGE_ID, fileName: "写真.png", mimeType: "image/png", width: 320, align: "left" } },
      { type: "paragraph" },
      paragraph("終わり"),
    ]);
    const before = String(body);
    const proposal = await editMarkdown(body, (markdown) => markdown);
    expect(proposal.isChanged).toBe(false);
    expect(String(body)).toBe(before);
  });

  it("表のセルを 1 つ直すと、そのセルの文字だけが変わり、列の幅・背景色・結合は残る", async () => {
    const table = (price: string): JSONContent => ({ type: "table", content: [
      row(header("品目", { colwidth: [180] }), header("値段", { colwidth: [90] }), header("備考")),
      row(cell("紙とペン", { colwidth: [180], rowspan: 2 }), cell(price, { colwidth: [90], backgroundColor: "yellow" }), cell("")),
      row(cell("120", { colwidth: [90] }), cell("来週")),
    ] });
    const body = bodyOf([table("100")]);
    const expected = String(bodyOf([table("250")]));
    const untouchedRow = elementAt(body, 0, 2);
    const proposal = await editMarkdown(body, (markdown) => markdown.replace("100", "250"));
    expect(String(body)).toBe(expected);
    expect(elementAt(body, 0, 2)).toBe(untouchedRow);
    expect(proposal.losses.lostFormatting).toEqual([]);
  });

  it("表に行と列を足しても、ほかのセルの書式は残り、足したセルは列の幅を引き継ぐ", async () => {
    const body = bodyOf([{ type: "table", content: [row(header("a", { colwidth: [180] }), header("b")), row(cell("1", { colwidth: [180], backgroundColor: "green" }), cell("2"))] }]);
    await editMarkdown(body, () => "| a | c | b |\n| --- | --- | --- |\n| 0 | 0 | 0 |\n| 1 | 9 | 2 |\n");
    const rows = blocksOf(body)[0]?.content ?? [];
    expect(rows.map((tableRow) => tableRow.content?.map((tableCell) => tableCell.content?.[0]?.content?.[0]?.text))).toEqual([["a", "c", "b"], ["0", "0", "0"], ["1", "9", "2"]]);
    expect(rows[1]?.content?.[0]?.attrs?.colwidth).toEqual([180]);
    expect(rows[2]?.content?.[0]?.attrs).toMatchObject({ colwidth: [180], backgroundColor: "green" });
  });

  it("結合したセルの空のマスに文字を入れると、結合を解き、失われた書式として知らせる", async () => {
    const body = bodyOf([{ type: "table", content: [row(header("a"), header("b")), row(cell("つなぐ", { colspan: 2 }))] }]);
    const proposal = await editMarkdown(body, () => "| a | b |\n| --- | --- |\n| つなぐ | 追加 |\n");
    expect(blocksOf(body)[0]?.content?.[1]?.content?.map((tableCell) => tableCell.content?.[0]?.content?.[0]?.text)).toEqual(["つなぐ", "追加"]);
    expect(proposal.losses.lostFormatting).toEqual([{ format: "mergedCells", before: 1, after: 0 }]);
  });

  it("文の一部を直しても、直していない文字の色は残り、色の付いた文字を書き換えると色を引き継ぐ", async () => {
    const body = bodyOf([paragraph("値段は", text("1980", RED), "円で、", text("至急", RED), "です")]);
    await editMarkdown(body, () => "値段は2480円で、至急ですよ\n");
    expect(blocksOf(body)[0]?.content).toEqual([text("値段は"), text("2480", RED), text("円で、"), text("至急", RED), text("ですよ")]);
  });

  it("Markdown では太字として読めない太字（後ろに字が続く「。」までの太字）がある段落を直しても、太字のまま残る", async () => {
    const bold = [{ type: "bold" }];
    const body = bodyOf([paragraph(text("値段は未定。", bold), "です。来週決めます")]);
    await editMarkdown(body, (markdown) => markdown.replace("来週", "明日"));
    expect(blocksOf(body)[0]?.content).toEqual([text("値段は未定。", bold), text("です。明日決めます")]);
    await editMarkdown(body, (markdown) => markdown.replace("未定", "千円"));
    expect(blocksOf(body)[0]?.content).toEqual([text("値段は千円。", bold), text("です。明日決めます")]);
  });

  it("ハイライトした文字を書き換えると、ハイライトの色を引き継ぐ", async () => {
    const pink = [{ type: "highlight", attrs: { color: "pink" } }];
    const body = bodyOf([paragraph("これは", text("大事", pink), "です")]);
    await editMarkdown(body, (markdown) => markdown.replace("大事", "とても重要"));
    expect(blocksOf(body)[0]?.content).toEqual([text("これは"), text("とても重要", pink), text("です")]);
  });

  it("段組みの中の段落を直しても、段組みと、ほかの段は残る", async () => {
    const columns = (left: string): JSONContent => ({ type: "columns", content: [{ type: "column", content: [paragraph(left)] }, { type: "column", content: [paragraph(text("右", RED)), paragraph("右の 2 つ目")] }] });
    const body = bodyOf([paragraph("前"), columns("左の文"), paragraph("後ろ")]);
    await editMarkdown(body, (markdown) => markdown.replace("左の文", "左の文を直した"));
    expect(String(body)).toBe(String(bodyOf([paragraph("前"), columns("左の文を直した"), paragraph("後ろ")])));
  });

  it("段組みの中のブロックの間に足した段落は、同じ段に入る", async () => {
    const body = bodyOf([{ type: "columns", content: [{ type: "column", content: [paragraph("左 1"), paragraph("左 2")] }, { type: "column", content: [paragraph("右")] }] }]);
    await editMarkdown(body, (markdown) => markdown.replace("左 2", "間\n\n左 2"));
    expect(blocksOf(body)[0]?.content?.map((column) => column.content?.map((block) => block.content?.[0]?.text))).toEqual([["左 1", "間", "左 2"], ["右"]]);
  });

  it("段落の前に別の段落を足しても、元の段落の要素は残る", async () => {
    const body = bodyOf([paragraph("一つ目の段落"), paragraph("二つ目の段落")]);
    const [first, second] = [body.get(0), body.get(1)];
    await editMarkdown(body, () => "足した段落\n\n一つ目の段落を直した\n\n二つ目の段落\n");
    expect(blocksOf(body).map((block) => block.content?.[0]?.text)).toEqual(["足した段落", "一つ目の段落を直した", "二つ目の段落"]);
    expect([body.get(1), body.get(2)]).toEqual([first, second]);
  });

  it("位置を動かした段落は、文字色ごと動く", async () => {
    const body = bodyOf([paragraph(text("赤い段落", RED)), paragraph("間の段落"), paragraph("最後の段落")]);
    await editMarkdown(body, () => "間の段落\n\n最後の段落\n\n赤い段落\n");
    expect(blocksOf(body)).toEqual([paragraph("間の段落"), paragraph("最後の段落"), paragraph(text("赤い段落", RED))]);
  });

  it("書き出せないブロック（先のメモが無い埋め込み）は、前後の段落を直しても残る", async () => {
    const body = bodyOf([paragraph("前の段落"), { type: "blockEmbed", attrs: { noteId: MISSING_NOTE_ID, blockId: "1a-2b" } }, paragraph("後ろの段落")]);
    await editMarkdown(body, () => "直した前の段落\n\n直した後ろの段落\n");
    expect(blocksOf(body).map((block) => block.content?.[0]?.text ?? block.type)).toEqual(["直した前の段落", "blockEmbed", "直した後ろの段落"]);
  });

  it("ブロックの ID は、行の末尾の「 ^ID」の印で、直したブロックに付いたままになる", async () => {
    const withId = (value: string, blockId: string): JSONContent => ({ ...paragraph(value), attrs: { blockId } });
    const body = bodyOf([withId("一", "1a-2b"), withId("二", "1a-3c")]);
    const proposal = await editMarkdown(body, () => "一\n\n二を直した ^1a-3c\n");
    expect(blocksOf(body).map((block) => [block.content?.[0]?.text, block.attrs?.blockId])).toEqual([["一", undefined], ["二を直した", "1a-3c"]]);
    expect(proposal.losses.removedBlockIds).toEqual(["1a-2b"]);
  });

  it("続けて並んだ箇条書き（読み直すと 1 つにつながる）は、前後だけを直せば、分かれたまま残る", async () => {
    const list = (value: string): JSONContent => ({ type: "bulletList", content: [{ type: "listItem", content: [paragraph(value)] }] });
    const body = bodyOf([paragraph("前"), list("一"), list("二")]);
    await editMarkdown(body, (markdown) => markdown.replace("前", "前を直した"));
    expect(blocksOf(body).map(({ type }) => type)).toEqual(["paragraph", "bulletList", "bulletList"]);
    await editMarkdown(body, (markdown) => markdown.replace("二", "二を直した"));
    expect(bodyToMarkdown(body, exportContext)).toBe("前を直した\n\n- 一\n- 二を直した");
  });

  it("全部を消すと、本文は空の段落 1 つになる", async () => {
    const body = bodyOf([paragraph("一"), paragraph("二")]);
    await editMarkdown(body, () => "");
    expect(blocksOf(body)).toEqual([{ type: "paragraph" }]);
  });

  it("写真のリンクを消すと、消えた添付として知らせる", async () => {
    const body = bodyOf([paragraph("文"), { type: "attachmentImage", attrs: { attachmentId: IMAGE_ID, fileName: "写真.png", mimeType: "image/png", width: 320 } }]);
    const { losses } = await editMarkdown(body, () => "文\n");
    expect(losses).toMatchObject({ removedAttachments: [{ attachmentId: IMAGE_ID, fileName: "写真.png" }], lostFormatting: [{ format: "imageLayout", before: 1, after: 0 }] });
  });

  it("ほかのデバイスで同じ段落の別の所を直していても、両方の直しが残る", async () => {
    const body = bodyOf([paragraph("前半の文。後半の文。"), paragraph("次の段落")]);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(body.doc!));
    ((other.getXmlFragment("body").get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(0, "【追記】");
    await editMarkdown(body, () => "足した段落\n\n前半の文。後半の文を直した。\n\n次の段落\n");
    Y.applyUpdate(body.doc!, Y.encodeStateAsUpdate(other));
    expect(blocksOf(body).map((block) => block.content?.[0]?.text)).toEqual(["足した段落", "【追記】前半の文。後半の文を直した。", "次の段落"]);
  });

  it("案を作ったあとで本文が変わっていたら、何も書かずに StaleBodyChangeError", async () => {
    const body = bodyOf([paragraph("元の文")]);
    const proposal = await createBodyChangeProposal({ body, markdown: "AI の文\n", exportContext, importContext });
    prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: [paragraph("利用者が書き換えた文")] }, body);
    expect(() => applyBodyChange(body, proposal)).toThrow(StaleBodyChangeError);
    expect(blocksOf(body)).toEqual([paragraph("利用者が書き換えた文")]);
  });
});
