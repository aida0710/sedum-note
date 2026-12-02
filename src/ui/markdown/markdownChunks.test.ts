import { describe, expect, it } from "vitest";
import { yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { bodyPlainText } from "../../core/notes/bodyText";
import { splitMarkdownAtBlockBoundaries } from "./markdownChunks";
import { type MarkdownImportContext, writeMarkdownToBody } from "./markdownDocument";

const importContext: MarkdownImportContext = { attachFile: async () => null, noteExists: () => false };

async function bodyFromMarkdown(markdown: string): Promise<Y.XmlFragment> {
  const body = new Y.Doc().getXmlFragment("body");
  await writeMarkdownToBody(markdown, body, importContext);
  return body;
}

// 区切りの中で切れてはいけない書き方を並べた 1 節。空行をはさむリスト、空行と字下げなしの行を含むコード、表、引用、数式。
function section(number: number): string {
  return [
    `## 節 ${number}`, "", `段落 ${number} の文。**太字**と[リンク](https://example.com/${number})。`, "",
    "- 一つ目", "", "- 二つ目", "", "  二つ目の続きの段落", "", "1. 手順", "", "2. 次の手順", "",
    "```ts", "const first = 1;", "", "字下げなしの行", "", "# 見出しに見える行", "```", "",
    "| 列 | 値 |", "| --- | --- |", `| a | ${number} |`, "", "> 引用の 1 行目", ">", "> 引用の 2 行目", "",
    "$$", "x^2", "", "y^2", "$$", "",
  ].join("\n");
}

describe("長い Markdown の区切り", () => {
  it("区切りをつなげると、元の Markdown に戻る", () => {
    const markdown = Array.from({ length: 40 }, (_, index) => section(index)).join("\n");
    const chunks = splitMarkdownAtBlockBoundaries(markdown, 10);
    expect(chunks.length).toBeGreaterThan(10);
    expect(chunks.join("\n")).toBe(markdown);
  });

  it("コードの囲みと数式の中、リストの項目・字下げ・引用・表の行の前では切らない", () => {
    const chunks = splitMarkdownAtBlockBoundaries(section(1), 1);
    for (const chunk of chunks) {
      expect(chunk.split("\n")[0]).toMatch(/^(## 節|段落|```ts|\$\$)/);
    }
    expect(chunks.find((chunk) => chunk.startsWith("```ts"))).toContain("# 見出しに見える行\n```");
    expect(chunks.find((chunk) => chunk.startsWith("$$"))).toContain("y^2\n$$");
  });

  it("リンクの定義や、空行で終わらない HTML がある文書は区切らない", () => {
    const paragraphs = Array.from({ length: 30 }, (_, index) => `段落 ${index}`).join("\n\n");
    expect(splitMarkdownAtBlockBoundaries(`${paragraphs}\n\n[名前]: https://example.com\n`, 5)).toHaveLength(1);
    expect(splitMarkdownAtBlockBoundaries(`<pre>\n\nx\n</pre>\n\n${paragraphs}`, 5)).toHaveLength(1);
    expect(splitMarkdownAtBlockBoundaries(`${paragraphs}\n\n[^1]: 脚注の文\n`, 5).length).toBeGreaterThan(1);
  });

  it("区切って取り込んだ本文は、節を 1 つずつ取り込んでつなげた本文と同じになる", async () => {
    const sections = Array.from({ length: 60 }, (_, index) => section(index));
    const whole = yXmlFragmentToProsemirrorJSON(await bodyFromMarkdown(sections.join("\n"))).content;
    const sectionBySection = [];
    for (const each of sections) {
      sectionBySection.push(...yXmlFragmentToProsemirrorJSON(await bodyFromMarkdown(each)).content);
    }
    expect(splitMarkdownAtBlockBoundaries(sections.join("\n")).length).toBeGreaterThan(1);
    expect(whole).toEqual(sectionBySection);
  });

  it("前の区切りにある脚注の印に、最後の区切りにある脚注の文が付く", async () => {
    const paragraphs = Array.from({ length: 600 }, (_, index) => `段落 ${index}`);
    const body = await bodyFromMarkdown(`最初の段落[^memo]\n\n${paragraphs.join("\n\n")}\n\n[^memo]: 離れた所の脚注の文\n`);
    expect(JSON.stringify(yXmlFragmentToProsemirrorJSON(body))).toContain("離れた所の脚注の文");
    expect(bodyPlainText(body)).toContain("段落 599");
  });
});
