// 本文の中の表を、上から数えた番号で探し、入れ替える。段組みやコールアウトの中の表も数える。

import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { documentSchema } from "../editor/documentSchema";
import { NoteToolError } from "./noteTool";

const TABLE_NODE = "table";

function tablesIn(node: JSONContent): JSONContent[] {
  return [...(node.type === TABLE_NODE ? [node] : []), ...(node.content ?? []).flatMap(tablesIn)];
}

export type FoundTable = {
  table: ProseMirrorNode;
  tableIndex: number;
  tableCount: number;
  // この表を、別の表に入れ替えた本文。
  replacedBy: (table: ProseMirrorNode) => JSONContent;
};

// 番号を渡さなければ、表が 1 つだけのときに限って、その表。
export function findTable(document: JSONContent, tableIndex: number | undefined): FoundTable {
  const tables = tablesIn(document);
  if (tables.length === 0) {
    throw new NoteToolError("there is no table in this note");
  }
  const found = tables[tableIndex ?? (tables.length === 1 ? 0 : -1)];
  if (!found) {
    throw new NoteToolError(`this note has ${tables.length} tables; pass a tableIndex from 0 to ${tables.length - 1}, counting from the top`);
  }
  const replaceIn = (node: JSONContent, replacement: JSONContent): JSONContent =>
    (node === found ? replacement : { ...node, ...(node.content ? { content: node.content.map((child) => replaceIn(child, replacement)) } : {}) });
  return {
    table: documentSchema().nodeFromJSON(found),
    tableIndex: tables.indexOf(found),
    tableCount: tables.length,
    replacedBy: (table) => replaceIn(document, table.toJSON() as JSONContent),
  };
}
