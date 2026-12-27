// メモの本文（Yjs の XmlFragment。Tiptap の文書）から、一覧の要約・検索・タグに使う平文と、
// 貼ってある添付を取り出す。エディタのライブラリを通さずに読むので、コアの試験でも使える。

import * as Y from "yjs";
import type { AttachmentReference } from "./noteRecords";

// 段落や見出しなど、後ろで改行にするブロックの種類（Tiptap のノード名）。
const BLOCK_NODE_NAMES = new Set(["paragraph", "heading", "listItem", "taskItem", "blockquote", "codeBlock", "tableCell", "tableHeader"]);
// 本文に貼った写真のノード（src/ui/editor/attachmentImageNode.tsx）。
export const ATTACHMENT_IMAGE_NODE = "attachmentImage";
// 本文に添付した写真以外のファイルのノード（src/ui/editor/attachmentFileNode.tsx）。
export const ATTACHMENT_FILE_NODE = "attachmentFile";
// ほかのメモへのリンクのノード（src/ui/editor/noteLinkNode.tsx）。リンク先はメモの ID で持つ。
export const NOTE_LINK_NODE = "noteLink";
// ほかのメモのブロックの埋め込みのノード（src/ui/editor/blockEmbedNode.tsx）。元のメモを ID で持つ。
export const BLOCK_EMBED_NODE = "blockEmbed";
// ほかのメモを ID（属性 noteId）で指すノード。
const NOTE_REFERENCE_NODE_NAMES = new Set([NOTE_LINK_NODE, BLOCK_EMBED_NODE]);
const ATTACHMENT_NODE_NAMES = new Set([ATTACHMENT_IMAGE_NODE, ATTACHMENT_FILE_NODE]);
// コードのブロックのノードと、行の中のコードの書式（Tiptap の名前）。
export const CODE_BLOCK_NODE = "codeBlock";
// 脚注の印。脚注の文は、本文の文字ではなく、この印の属性 text に持つ。
export const FOOTNOTE_NODE = "footnoteReference";
export const CODE_MARK = "code";

// 段落の中の改行のノード（Tiptap の名前）。
const HARD_BREAK_NODE = "hardBreak";

type BodyNode = Y.XmlFragment | Y.XmlElement | Y.XmlText | Y.XmlHook;

// Y.XmlText の toDelta の 1 つ分。attributes は書式（太字など）で、Tiptap の書式の名前をキーに持つ。
export type TextOperation = { insert: string; attributes?: Record<string, unknown> };

// 本文の中の文字のまとまり（Y.XmlText）のうち、コードのブロックの外にあるもの。
// 行の中のコードの書式は、まとまりの中の書式なので、ここでは除かない。
export function* textsOutsideCodeBlocks(node: Y.XmlFragment | Y.XmlElement): Generator<Y.XmlText> {
  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText) {
      yield child;
    } else if (child instanceof Y.XmlElement && child.nodeName !== CODE_BLOCK_NODE) {
      yield* textsOutsideCodeBlocks(child);
    }
  }
}

export function bodyPlainText(body: Y.XmlFragment): string {
  const parts: string[] = [];
  collectText(body, parts);
  return parts.join("").replace(/\n{2,}/g, "\n").trim();
}

// 本文の行を、上から順に 1 つずつ返す（空の行も返す）。頭だけを使うときに、長い本文を最後まで読まずに済む。
// 段落の中の改行（Shift+Enter）でも行を分ける。
export function* bodyLines(body: Y.XmlFragment): Generator<string> {
  for (const block of body.toArray()) {
    const parts: string[] = [];
    collectText(block as BodyNode, parts, (node) => (node.nodeName === HARD_BREAK_NODE ? "\n" : null));
    yield* parts.join("").split("\n");
  }
}

// 本文の中の 1 つのノードの平文。
export function nodePlainText(node: Y.XmlElement): string {
  const parts: string[] = [];
  collectText(node, parts);
  return parts.join("").replace(/\n{2,}/g, "\n").trim();
}

// 数式のノード（src/ui/editor/mathNodes.tsx）。式は、本文の文字ではなく、属性 latex に持つ。
const INLINE_MATH_NODE = "inlineMath";
const BLOCK_MATH_NODE = "blockMath";

// テキストのファイルに書き出す本文。平文（bodyPlainText）に、文字として持っていないもの（数式の式、ほかのメモへのリンクの
// 題）を足す。noteTitle は、リンク先のメモの題（無くなったメモは null）。
export function bodyExportText(body: Y.XmlFragment, noteTitle: (noteId: string) => string | null): string {
  const parts: string[] = [];
  collectText(body, parts, (node) => {
    if (node.nodeName === INLINE_MATH_NODE || node.nodeName === BLOCK_MATH_NODE) {
      const latex = String(node.getAttribute("latex") ?? "");
      return node.nodeName === BLOCK_MATH_NODE ? `${latex}\n` : latex;
    }
    return node.nodeName === NOTE_LINK_NODE ? noteTitle(String(node.getAttribute("noteId") ?? "")) ?? "" : null;
  });
  return parts.join("").replace(/\n{2,}/g, "\n").trim();
}

// textOfNode が文字を返したノードは、中へ降りずに、その文字を本文の文字として扱う。
function collectText(node: BodyNode, parts: string[], textOfNode?: (node: Y.XmlElement) => string | null): void {
  if (node instanceof Y.XmlText) {
    // toString は書式をタグとして含むので、挿入された文字だけを拾う。
    for (const operation of node.toDelta() as Array<{ insert?: unknown }>) {
      if (typeof operation.insert === "string") {
        parts.push(operation.insert);
      }
    }
    return;
  }
  if (node instanceof Y.XmlHook) {
    return;
  }
  const ownText = node instanceof Y.XmlElement ? textOfNode?.(node) ?? null : null;
  if (ownText !== null) {
    parts.push(ownText);
    return;
  }
  for (const child of node.toArray()) {
    collectText(child as BodyNode, parts, textOfNode);
  }
  if (node instanceof Y.XmlElement && BLOCK_NODE_NAMES.has(node.nodeName)) {
    parts.push("\n");
  }
}

// 本文の脚注の文（出てくる順）。脚注の文は印の属性に持つので、bodyPlainText には入らない。
export function bodyFootnoteTexts(body: Y.XmlFragment): string[] {
  const texts: string[] = [];
  const visit = (node: BodyNode) => {
    if (node instanceof Y.XmlElement && node.nodeName === FOOTNOTE_NODE) {
      const text = node.getAttribute("text");
      if (typeof text === "string" && text !== "") {
        texts.push(text);
      }
      return;
    }
    if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
      node.toArray().forEach((child) => visit(child as BodyNode));
    }
  };
  visit(body);
  return texts;
}

// 本文に貼ってある添付（写真とファイル）。本文のノードから導くので、別に持つ一覧と食い違うことがない。
export function bodyAttachments(body: Y.XmlFragment): AttachmentReference[] {
  const attachments: AttachmentReference[] = [];
  const visit = (node: BodyNode) => {
    if (node instanceof Y.XmlElement && ATTACHMENT_NODE_NAMES.has(node.nodeName)) {
      const id = node.getAttribute("attachmentId");
      if (typeof id === "string") {
        attachments.push({
          id,
          mimeType: String(node.getAttribute("mimeType") ?? "application/octet-stream"),
          fileName: String(node.getAttribute("fileName") ?? ""),
          byteLength: Number(node.getAttribute("byteLength") ?? 0) || 0,
        });
      }
    }
    if (node instanceof Y.XmlFragment || node instanceof Y.XmlElement) {
      node.toArray().forEach((child) => visit(child as BodyNode));
    }
  };
  visit(body);
  return attachments;
}

// 本文の中の、メモへのリンクと埋め込みが指すメモの ID（重なりなし）。
export function bodyLinkedNoteIds(body: Y.XmlFragment): string[] {
  const noteIds = new Set<string>();
  const visit = (node: BodyNode) => {
    if (node instanceof Y.XmlElement && NOTE_REFERENCE_NODE_NAMES.has(node.nodeName)) {
      const noteId = node.getAttribute("noteId");
      if (typeof noteId === "string") {
        noteIds.add(noteId);
      }
    }
    if (node instanceof Y.XmlFragment || node instanceof Y.XmlElement) {
      node.toArray().forEach((child) => visit(child as BodyNode));
    }
  };
  visit(body);
  return [...noteIds];
}

// UpNote と同じく、本文の「#言葉」をタグとして扱う。見出しの記号と区別するため、
// # の直後に空白を置かないものだけを拾う。
// # の前は、文字・数字・_ でなければよい（「本文。#小説」のように、句読点やかっこのすぐ後ろのタグも拾う）。
// URL の中の #（「…/#top」「…page#top」）と、文字参照（&#123;）、続けた ## は拾わない。
const TAG_CHARACTER = "[\\p{L}\\p{N}_\\-/]";
const HASHTAG_START = "(?<![\\p{L}\\p{N}_/&#])#";
const HASHTAG_PATTERN = new RegExp(`${HASHTAG_START}(${TAG_CHARACTER}+)`, "gu");
const TAG_NAME_PATTERN = new RegExp(`^${TAG_CHARACTER}+$`, "u");

// タグの名前（# を除いたもの）として読める文字か。
export const isTagName = (text: string): boolean => TAG_NAME_PATTERN.test(text);

// 本文の中の、そのタグだけに当たる正規表現の元の文字（#work は #workshop に当たらない）。tag は isTagName に当てはまる名前。
export const hashtagPatternOf = (tag: string): string => `${HASHTAG_START}${tag}(?!${TAG_CHARACTER})`;

export function plainTextHashtags(text: string): string[] {
  const tags = new Set<string>();
  for (const match of text.matchAll(HASHTAG_PATTERN)) {
    if (match[1]) {
      tags.add(match[1]);
    }
  }
  return [...tags];
}
