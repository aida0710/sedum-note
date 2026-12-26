import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { appendParagraph, appendTaskItem } from "./bodyFixtures";
import { noteContentFixture } from "./noteFixtures";
import { titleOrFirstLine } from "./noteTitles";

function noteWith(title: string, writeBody: (body: Y.XmlFragment) => void) {
  const body = new Y.Doc().getXmlFragment("body");
  writeBody(body);
  return { content: noteContentFixture({ title, createdAt: "2026-12-26T00:00:00.000Z" }), body };
}

describe("一覧に出すメモの名前", () => {
  it("題があれば題を、無ければ本文の空でない最初の行を返す", () => {
    const writeBody = (body: Y.XmlFragment) => ["  ", "牛乳と卵を買う", "帰りに郵便局"].forEach((text) => appendParagraph(body, text));
    expect(titleOrFirstLine(noteWith("買い物", writeBody))).toBe("買い物");
    expect(titleOrFirstLine(noteWith("", writeBody))).toBe("牛乳と卵を買う");
  });

  it("段落の中で改行していれば、改行の前までを返す", () => {
    const note = noteWith("", (body) => {
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [new Y.XmlText("牛乳"), new Y.XmlElement("hardBreak"), new Y.XmlText("卵")]);
      body.insert(0, [paragraph]);
    });
    expect(titleOrFirstLine(note)).toBe("牛乳");
  });

  it("期限の印は名前に入れない。印だけの行は飛ばす", () => {
    const note = noteWith("", (body) => {
      appendTaskItem(body, "📅 2026-12-27 09:00");
      appendTaskItem(body, "歯医者に電話 📅 2026-12-28 09:00");
    });
    expect(titleOrFirstLine(note)).toBe("歯医者に電話");
  });

  it("長い行は 60 文字で切って「…」を付ける", () => {
    const note = noteWith("", (body) => appendParagraph(body, "𠮷".repeat(61)));
    expect(titleOrFirstLine(note)).toBe(`${"𠮷".repeat(60)}…`);
  });

  it("題も本文の文字も無ければ、空の文字を返す", () => {
    expect(titleOrFirstLine(noteWith("", (body) => appendParagraph(body, "")))).toBe("");
  });
});
