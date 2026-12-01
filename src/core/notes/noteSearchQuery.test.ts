import { describe, expect, it } from "vitest";
import { matchesNoteSearch, noteTitleFromSearchText, parseNoteSearchQuery, type SearchableNote } from "./noteSearchQuery";

const notebookNames = new Map([["work", ["仕事"]], ["trip", ["旅行 計画"]], ["minutes", ["議事録", "仕事"]]]);
const namesOf = (notebookId: string) => notebookNames.get(notebookId) ?? [];

function note(overrides: Partial<SearchableNote>): SearchableNote {
  return { title: "", plainText: "", tags: [], notebookId: null, ...overrides };
}

describe("メモ全体の検索の言葉", () => {
  it("#タグ・notebook:・引用符を、言葉と分けて読む", () => {
    expect(parseNoteSearchQuery('会議 #ToDo notebook:仕事 "次の 予定" ノートブック:"旅行 計画" tag:沖縄')).toEqual({
      words: ["会議", "次の 予定"], tags: ["todo", "沖縄"], notebookNames: ["仕事", "旅行 計画"],
    });
  });

  it("言葉は題か本文に、タグはタグに、ノートブックは名前の一部に当たったメモだけを残す", () => {
    const meeting = note({ title: "会議の記録", plainText: "予算の話", tags: ["todo"], notebookId: "work" });
    const matches = (text: string) => matchesNoteSearch(meeting, parseNoteSearchQuery(text), namesOf);
    expect(matches("予算 #todo notebook:仕事")).toBe(true);
    expect(matches("予算 #沖縄")).toBe(false);
    expect(matches("notebook:旅行")).toBe(false);
    expect(matches("notebook:仕")).toBe(true);
  });

  it("全角と半角、大文字と小文字を区別せずに当たる（言葉・タグ・ノートブックの名前）", () => {
    const note = { title: "型番ＡＢＣ－１２３", plainText: "旅行ｶﾞｲﾄﾞを読む", tags: ["ＴＯＤＯ"], notebookId: "n1" };
    const notebookNamesOf = (notebookId: string) => (notebookId === "n1" ? ["仕事Ｗｏｒｋ"] : []);
    expect(matchesNoteSearch(note, parseNoteSearchQuery("abc ガイド"), notebookNamesOf)).toBe(true);
    expect(matchesNoteSearch(note, parseNoteSearchQuery("ａｂｃ"), notebookNamesOf)).toBe(true);
    expect(matchesNoteSearch(note, parseNoteSearchQuery("#todo"), notebookNamesOf)).toBe(true);
    // 絞り込みの印を全角で打っても読む。
    expect(matchesNoteSearch(note, parseNoteSearchQuery("＃ｔｏｄｏ notebook：work"), notebookNamesOf)).toBe(true);
    expect(matchesNoteSearch(note, parseNoteSearchQuery("xyz"), notebookNamesOf)).toBe(false);
  });
});

describe("検索した言葉から作るメモの題", () => {
  it("絞り込み（#タグ・notebook:）を除き、言葉を打ったままの形で並べる", () => {
    expect(noteTitleFromSearchText("notebook:仕事 #会議 新しい Project")).toBe("新しい Project");
    expect(noteTitleFromSearchText('"来週の 買い物"')).toBe("来週の 買い物");
  });

  it("絞り込みだけの検索からは、題を作らない", () => {
    expect(noteTitleFromSearchText("notebook:仕事 ＃会議")).toBe("");
  });
});

