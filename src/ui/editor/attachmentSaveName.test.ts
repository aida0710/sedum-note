import { describe, expect, it } from "vitest";
import { attachmentSaveName } from "./attachmentSaveName";

describe("添付を保存するときの名前", () => {
  it("拡張子のある名前は、そのまま使う", () => {
    expect(attachmentSaveName({ fileName: "IMG_0001.jpg", mimeType: "image/jpeg" })).toBe("IMG_0001.jpg");
    expect(attachmentSaveName({ fileName: "見積書.pdf", mimeType: "application/pdf" })).toBe("見積書.pdf");
  });

  it("拡張子の無い写真には、種類から拡張子を足す", () => {
    expect(attachmentSaveName({ fileName: "スクリーンショット", mimeType: "image/png" })).toBe("スクリーンショット.png");
    expect(attachmentSaveName({ fileName: "図", mimeType: "image/svg+xml" })).toBe("図.svg");
  });

  it("名前の無い写真は、image に拡張子を足した名前にする", () => {
    expect(attachmentSaveName({ fileName: "", mimeType: "image/webp" })).toBe("image.webp");
  });

  it("写真以外の拡張子の無い名前は、そのまま使う", () => {
    expect(attachmentSaveName({ fileName: "README", mimeType: "application/octet-stream" })).toBe("README");
  });
});
