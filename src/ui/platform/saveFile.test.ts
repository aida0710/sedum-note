import { describe, expect, it } from "vitest";
import { saveDialogFilters } from "./saveFile";

describe("保存のダイアログのファイルの種類", () => {
  it("入れてある名前の拡張子を、種類として 1 つ出す", () => {
    expect(saveDialogFilters("議事録.md", false)).toEqual([{ name: "md", extensions: ["md"] }]);
    expect(saveDialogFilters("sedum-note-backup-20261201.sedumbackup", false)).toEqual([{ name: "sedumbackup", extensions: ["sedumbackup"] }]);
  });

  it("拡張子の無い名前と、Android では、種類を出さない", () => {
    expect(saveDialogFilters("README", false)).toBeUndefined();
    expect(saveDialogFilters("議事録.md", true)).toBeUndefined();
  });
});
