// Markdown から読んだものを、文書の決まり（スキーマ）に合わせる。Markdown には、コードの中の太字や、見出しだけの箇条書きの項目のように、
// この文書では表せないものを書ける。決まりに合わないものは、エディタが開いたときに本文から消すので、消えない形にしておく。

import type { JSONContent } from "@tiptap/core";
import { Fragment, Mark } from "@tiptap/pm/model";
import { documentSchema } from "../editor/documentSchema";

export type InlineMark = NonNullable<JSONContent["marks"]>[number];

// 書式を決まった並び順にし、一緒には付けられないもの（コードと太字など）は、あとのものだけにする。
export function allowedMarks(marks: InlineMark[]): InlineMark[] {
  const schema = documentSchema();
  return marks.reduce((set, mark) => schema.markFromJSON(mark).addToSet(set), Mark.none).map((mark) => mark.toJSON() as InlineMark);
}

// 足りない中身（空の項目の段落、見出しで始まる項目の前の段落）は補う。補っても決まりに合わないものは、そのまま返す。
export function fitToSchema(node: JSONContent): JSONContent {
  const fitted: JSONContent = { ...node, ...(node.marks ? { marks: allowedMarks(node.marks) } : {}) };
  const schema = documentSchema();
  const type = schema.nodes[node.type ?? ""];
  if (!type || type.isLeaf) {
    return fitted;
  }
  const children = (node.content ?? []).map(fitToSchema);
  const content = Fragment.from(children.map((child) => schema.nodeFromJSON(child)));
  const filled = type.validContent(content) ? null : type.createAndFill(node.attrs, content);
  return filled ? { ...fitted, content: filled.content.toJSON() as JSONContent[] } : { ...fitted, ...(node.content ? { content: children } : {}) };
}
