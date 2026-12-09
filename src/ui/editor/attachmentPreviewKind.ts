// 添付したファイルを、メモの中でどの形で見られるか（PDF のプレビュー、音声・動画の再生、文字のプレビュー）を決める。
//
// 種類（MIME）だけでは決めない。ファイルを選んだ OS が種類を付けないもの（.md、.log など）や、zip から取り込んだものは、
// 種類が application/octet-stream になっているので、名前の拡張子も見る。

export type AttachmentPreviewKind = "pdf" | "audio" | "video" | "text";

const VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "webm", "mov", "ogv"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "wav", "ogg", "oga", "flac", "aac"]);
// 文字として読めるファイルの拡張子。メモによく添付する、文書・表・設定・ログ・ソースコード。
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "log", "yaml", "yml", "toml", "ini", "conf", "env", "xml", "html", "htm", "css",
  "js", "mjs", "ts", "tsx", "jsx", "py", "rb", "go", "rs", "java", "kt", "c", "h", "cpp", "cs", "php", "sh", "bash", "ps1", "bat", "sql", "tex", "srt", "vtt",
]);
// 種類が text/ で始まらない、文字のファイル。
const TEXT_MIME_TYPES = new Set(["application/json", "application/xml", "application/x-yaml", "application/toml", "application/x-sh", "application/javascript"]);

export function attachmentPreviewKindOf({ fileName, mimeType }: { fileName: string; mimeType: string }): AttachmentPreviewKind | null {
  const extension = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase() : "";
  if (mimeType === "application/pdf" || extension === "pdf") {
    return "pdf";
  }
  if (mimeType.startsWith("audio/") || AUDIO_EXTENSIONS.has(extension)) {
    return "audio";
  }
  if (mimeType.startsWith("video/") || VIDEO_EXTENSIONS.has(extension)) {
    return "video";
  }
  if (mimeType.startsWith("text/") || TEXT_MIME_TYPES.has(mimeType) || TEXT_EXTENSIONS.has(extension)) {
    return "text";
  }
  return null;
}
