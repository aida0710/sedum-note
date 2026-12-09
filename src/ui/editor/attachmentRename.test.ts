import { describe, expect, it } from "vitest";
import { attachmentNameProblem, renamedAttachmentName } from "./attachmentRename";

describe("添付の名前の変更", () => {
  it("拡張子まで入力した名前は、そのまま付ける", () => {
    expect(renamedAttachmentName({ currentName: "image.png", typedName: "構成図.png" })).toBe("構成図.png");
    expect(renamedAttachmentName({ currentName: "image.png", typedName: "構成図.webp" })).toBe("構成図.webp");
  });

  it("拡張子を消して入力すると、元の拡張子を付け直す", () => {
    expect(renamedAttachmentName({ currentName: "image.png", typedName: " 構成図 " })).toBe("構成図.png");
    expect(renamedAttachmentName({ currentName: "見積書.pdf", typedName: "見積書 第2版" })).toBe("見積書 第2版.pdf");
  });

  it("元の名前に拡張子が無ければ、入力した名前のままにする", () => {
    expect(renamedAttachmentName({ currentName: "README", typedName: "LICENSE" })).toBe("LICENSE");
  });

  it("空の名前と、フォルダの区切りを含む名前は付けられない", () => {
    expect(attachmentNameProblem("  ")).toBe("editor.attachmentNameEmpty");
    expect(attachmentNameProblem("2026/構成図.png")).toBe("editor.attachmentNameHasSeparator");
    expect(attachmentNameProblem("C:\\構成図.png")).toBe("editor.attachmentNameHasSeparator");
    expect(attachmentNameProblem("構成図.png")).toBeNull();
  });
});
