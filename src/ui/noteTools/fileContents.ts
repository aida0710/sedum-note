// ツールの引数で受け取る、ファイルの中身（文字のファイルは text、ほかは base64）。

import { base64ToBytes } from "../../core/crypto/base64";
import { NoteToolError } from "./noteTool";

export const FILE_TEXT_SCHEMA = { type: "string", description: "The contents of a text file" };
export const FILE_BASE64_SCHEMA = { type: "string", description: "The contents of any other file, as base64" };

export function fileBytesOf({ text, base64 }: { text?: string; base64?: string }): Uint8Array {
  if ((text === undefined) === (base64 === undefined)) {
    throw new NoteToolError("pass the contents of a file as either text or base64");
  }
  if (text !== undefined) {
    return new TextEncoder().encode(text);
  }
  try {
    return base64ToBytes(base64!.replace(/\s/g, ""));
  } catch {
    throw new NoteToolError("base64 is not valid base64");
  }
}
