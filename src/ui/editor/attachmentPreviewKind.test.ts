import { describe, expect, it } from "vitest";
import { attachmentPreviewKindOf } from "./attachmentPreviewKind";

describe("添付の見方", () => {
  it("種類（MIME）から決める", () => {
    expect(attachmentPreviewKindOf({ fileName: "資料.pdf", mimeType: "application/pdf" })).toBe("pdf");
    expect(attachmentPreviewKindOf({ fileName: "録音.m4a", mimeType: "audio/mp4" })).toBe("audio");
    expect(attachmentPreviewKindOf({ fileName: "録画.mp4", mimeType: "video/mp4" })).toBe("video");
    expect(attachmentPreviewKindOf({ fileName: "一覧.csv", mimeType: "text/csv" })).toBe("text");
    expect(attachmentPreviewKindOf({ fileName: "設定.json", mimeType: "application/json" })).toBe("text");
  });

  it("種類が付いていないファイルは、名前の拡張子から決める", () => {
    expect(attachmentPreviewKindOf({ fileName: "README.md", mimeType: "application/octet-stream" })).toBe("text");
    expect(attachmentPreviewKindOf({ fileName: "server.LOG", mimeType: "application/octet-stream" })).toBe("text");
    expect(attachmentPreviewKindOf({ fileName: "clip.webm", mimeType: "application/octet-stream" })).toBe("video");
    expect(attachmentPreviewKindOf({ fileName: "voice.mp3", mimeType: "application/octet-stream" })).toBe("audio");
    expect(attachmentPreviewKindOf({ fileName: "資料.pdf", mimeType: "application/octet-stream" })).toBe("pdf");
  });

  it("中を見られないファイルは null", () => {
    expect(attachmentPreviewKindOf({ fileName: "archive.zip", mimeType: "application/zip" })).toBeNull();
    expect(attachmentPreviewKindOf({ fileName: "表.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })).toBeNull();
    expect(attachmentPreviewKindOf({ fileName: "README", mimeType: "application/octet-stream" })).toBeNull();
  });
});
