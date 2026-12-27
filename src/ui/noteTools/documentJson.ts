// エディタの文書（ProseMirror の JSON）どうしを比べる部品。

import type { JSONContent } from "@tiptap/core";
import { yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import type * as Y from "yjs";
import { CODE_BLOCK_NODE } from "../../core/notes/bodyText";

export const bodyJsonOf = (body: Y.XmlFragment): JSONContent => yXmlFragmentToProsemirrorJSON(body) as JSONContent;

// 属性の並び順と、値の無い属性（null・undefined）の有無によらない、比べるための文字。
export function comparableJson(value: unknown): string {
  return JSON.stringify(withSortedKeys(value)) ?? "null";
}

function withSortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withSortedKeys);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const entries = Object.entries(value).filter(([, entryValue]) => entryValue !== null && entryValue !== undefined);
  return Object.fromEntries(entries.sort(([left], [right]) => (left < right ? -1 : 1)).map(([key, entryValue]) => [key, withSortedKeys(entryValue)]));
}

export function isSameJson(left: unknown, right: unknown): boolean {
  return comparableJson(left) === comparableJson(right);
}

// 中に文字を直に持つブロック。
export const TEXT_BLOCK_NODES: readonly string[] = ["paragraph", "heading", CODE_BLOCK_NODE];

// ノードの中の文字。文字を持てないノード（数式、添付など）は、属性を文字の代わりにする。
export function comparableText(node: JSONContent): string {
  if (node.type === "text") {
    return node.text ?? "";
  }
  if (node.content || TEXT_BLOCK_NODES.includes(node.type ?? "")) {
    return (node.content ?? []).map(comparableText).join(TEXT_BLOCK_NODES.includes(node.type ?? "") ? "" : "\n");
  }
  return node.attrs ? comparableJson(node.attrs) : "";
}
