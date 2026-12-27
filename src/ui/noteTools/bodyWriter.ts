// 直したあとの本文を、今の本文（Yjs の文書）に書く。変わらないブロック・行・セルは Yjs の要素のまま残し、変わった所だけを書く。
// 要素が残っていれば、同じときにほかのデバイスで書いた分が、マージでそのまま合わさる。
//
// 1 つの段落の中は y-tiptap の updateYFragment に任せる（エディタと同じ書き方）。並びの突き合わせは任せない。
// updateYFragment は種類の同じ隣どうしを上書きするので、段落の前に 1 つ足しただけで、後ろの段落の要素が別の段落のものになる。

import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { prosemirrorJSONToYXmlFragment, updateYFragment } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { copyBodyBlocks } from "../../core/notes/bodyCopy";
import { NOTE_TOOL_ORIGIN } from "../../core/notes/recordDocument";
import { documentSchema } from "../editor/documentSchema";
import { bodyJsonOf, comparableJson, comparableText, isSameJson } from "./documentJson";
import { alignSequences, textSimilarity } from "./sequenceAlignment";

// 1 つのトランザクションで書くので、ほかのデバイスには 1 つの変更として届き、開いているエディタでは 1 回の取り消しで戻る。
export function writeBodyDocument(body: Y.XmlFragment, document: JSONContent): void {
  const write = () => writeChildren(body, bodyJsonOf(body).content ?? [], document.content ?? []);
  if (body.doc) {
    body.doc.transact(write, NOTE_TOOL_ORIGIN);
  } else {
    write();
  }
}

// 今の本文の、index 番目のブロックの前に足す。ほかのブロックには触らないので、ほかの所を書いている編集とは、ぶつからない。
export function insertBodyBlocks(body: Y.XmlFragment, index: number, blocks: JSONContent[]): void {
  body.doc!.transact(() => body.insert(index, elementsOf(blocks)), NOTE_TOOL_ORIGIN);
}

// 書き換えて済む（要素を残せる）のは、同じ種類のものどうしだけ。
const elementSimilarity = (left: JSONContent, right: JSONContent): number =>
  (left.type !== right.type ? 0 : Math.max(textSimilarity(comparableText(left), comparableText(right)), Number.MIN_VALUE));

function writeChildren(parent: Y.XmlFragment, current: JSONContent[], target: JSONContent[]): void {
  const alignment = alignSequences({ oldItems: current, newItems: target, keyOf: comparableJson, similarityOf: elementSimilarity });
  const keptIndexes = new Set(alignment.values());
  // 後ろから消せば、前の番号は変わらない。
  for (let index = current.length - 1; index >= 0; index -= 1) {
    if (!keptIndexes.has(index)) {
      parent.delete(index, 1);
    }
  }
  target.forEach((node, index) => {
    const oldIndex = alignment.get(index);
    if (oldIndex === undefined) {
      parent.insert(index, elementsOf([node]));
    } else if (!isSameJson(current[oldIndex], node)) {
      writeElement(parent.get(index) as Y.XmlElement, current[oldIndex]!, node);
    }
  });
}

function writeElement(element: Y.XmlElement, current: JSONContent, target: JSONContent): void {
  const targetNode = documentSchema().nodeFromJSON(target);
  if (targetNode.isTextblock || targetNode.isLeaf) {
    writeTextBlock(element, targetNode);
    return;
  }
  for (const name of new Set([...Object.keys(current.attrs ?? {}), ...Object.keys(targetNode.attrs)])) {
    const value: unknown = targetNode.attrs[name];
    if (value === null || value === undefined) {
      element.removeAttribute(name);
    } else if (!isSameJson(current.attrs?.[name], value)) {
      element.setAttribute(name, value as string);
    }
  }
  writeChildren(element, current.content ?? [], target.content ?? []);
}

function writeTextBlock(element: Y.XmlElement, target: ProseMirrorNode): void {
  updateYFragment(element.doc!, element, target, { mapping: new Map(), isOMark: new Map() });
}

// 本文に入れられる Yjs の要素にする（いったん別の文書に入れてから写す）。
function elementsOf(nodes: JSONContent[]): Y.XmlElement[] {
  const staging = new Y.Doc();
  const staged = staging.getXmlFragment("staged");
  prosemirrorJSONToYXmlFragment(documentSchema(), { type: "doc", content: nodes }, staged);
  const elements = copyBodyBlocks(staged);
  staging.destroy();
  return elements;
}
