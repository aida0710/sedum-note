import { describe, expect, it } from "vitest";
import type { LiveNotebook, NoteContent } from "../../core/notes/noteRecords";
import { homeViewsOf } from "./noteHomeViews";

function noteWith(content: Partial<NoteContent>) {
  return { content: { trashedAt: null, isTemplate: false, notebookId: null, ...content } as NoteContent };
}

function notebook(id: string, parentId: string | null): LiveNotebook {
  return { id, content: { parentId } } as LiveNotebook;
}

describe("メモの置き場所", () => {
  it("ノートブックに入れたメモは、そのノートブックと親のノートブックを全部返す", () => {
    const notebooks = [notebook("travel", null), notebook("kyoto", "travel"), notebook("temples", "kyoto")];
    expect(homeViewsOf(noteWith({ notebookId: "temples" }), notebooks)).toEqual([
      { kind: "notebook", notebookId: "temples" }, { kind: "notebook", notebookId: "kyoto" }, { kind: "notebook", notebookId: "travel" },
    ]);
  });

  it("どこにも入れていないメモは「未指定」、テンプレートは「テンプレート」を返す", () => {
    expect(homeViewsOf(noteWith({}), [])).toEqual([{ kind: "unassigned" }]);
    expect(homeViewsOf(noteWith({ isTemplate: true }), [])).toEqual([{ kind: "templates" }]);
  });

  it("ゴミ箱に入れたメモは、ノートブックに入っていてもゴミ箱を返す", () => {
    expect(homeViewsOf(noteWith({ trashedAt: "2026-12-26T00:00:00.000Z", notebookId: "travel" }), [notebook("travel", null)])).toEqual([{ kind: "trash" }]);
  });
});
