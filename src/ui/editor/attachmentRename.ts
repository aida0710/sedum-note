// 本文の添付（写真・ファイル）の名前を変えるときの、入力した名前の点検と、付ける名前の決め方。

import type { MessageKey } from "../i18n/translate";

// 名前に使えない文字。保存するときにフォルダの区切りと読まれる。
const PATH_SEPARATOR_PATTERN = /[/\\]/;
const EXTENSION_PATTERN = /\.[A-Za-z0-9]+$/;

// 入力した名前を付けられないときは、その理由の文のキー。付けられるなら null。
export function attachmentNameProblem(typedName: string): MessageKey | null {
  if (typedName.trim() === "") {
    return "editor.attachmentNameEmpty";
  }
  return PATH_SEPARATOR_PATTERN.test(typedName) ? "editor.attachmentNameHasSeparator" : null;
}

// 付ける名前。拡張子を消して入力したときは、元の拡張子を付け直す（拡張子が無いと、保存したファイルを OS が開けない）。
export function renamedAttachmentName({ currentName, typedName }: { currentName: string; typedName: string }): string {
  const name = typedName.trim();
  const currentExtension = EXTENSION_PATTERN.exec(currentName)?.[0] ?? "";
  return EXTENSION_PATTERN.test(name) ? name : `${name}${currentExtension}`;
}
