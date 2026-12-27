// 本文の書き換えの案。AI（や MCP のクライアント）は直したあとの本文の全体を Markdown で渡すので、今の本文と突き合わせ
// （bodyMerge.ts）、直した所だけを変えた本文を作る。案を作ってから書くまでの間に本文が変わっていたら、書かずに断る。
// エディタを通さずに書くので、エディタで開いていないメモにも使える（開いているメモは、エディタが変更を受け取る）。

import type { JSONContent } from "@tiptap/core";
import type * as Y from "yjs";
import { documentSchema } from "../editor/documentSchema";
import { type BodyExportContext, bodyToMarkdown, documentBlockMarkdowns, documentToMarkdown, type ImportedBlockIds, type MarkdownImportContext, type MarkdownImportProblem, markdownToBodyBlocks } from "../markdown/markdownDocument";
import { type BlockHunk, diffBlocks } from "./blockDiff";
import { type BodyLosses, bodyLossesBetween } from "./bodyLosses";
import { type BlockReader, mergeBlocks } from "./bodyMerge";
import { bodyRevisionOf } from "./bodyRevision";
import { writeBodyDocument } from "./bodyWriter";
import { bodyJsonOf, isSameJson } from "./documentJson";

// 案を作ったあとで本文が変わっていて、案のとおりには書けない。
export class StaleBodyChangeError extends Error {
  constructor() {
    super("the note changed after the change was prepared");
    this.name = "StaleBodyChangeError";
  }
}

export type BodyChangeProposal = {
  // 案を作ったときの本文の版。
  baseRevision: string;
  newDocument: JSONContent;
  // 直したあとの本文が、今の本文と違うか。
  isChanged: boolean;
  // 直す前と後の本文の、ブロックごとの Markdown。hunks は、oldBlocks の [oldStart, oldEnd) が newBlocks の [newStart, newEnd) に変わる所。
  oldBlocks: string[];
  newBlocks: string[];
  hunks: BlockHunk[];
  losses: BodyLosses;
  // 渡された Markdown のうち、書いてあったとおりには読めなかったもの（今の本文に前からあるものは除く）。
  problems: MarkdownImportProblem[];
};

type ProposalInput = { body: Y.XmlFragment; markdown: string; exportContext: BodyExportContext; importContext: MarkdownImportContext };

export async function createBodyChangeProposal({ body, markdown, exportContext, importContext }: ProposalInput): Promise<BodyChangeProposal> {
  const baseRevision = bodyRevisionOf(body);
  const oldDocument = bodyJsonOf(body);
  const [theirs, base] = [await readMarkdown(markdown, importContext), await readMarkdown(bodyToMarkdown(body, exportContext), importContext)];
  const merged = await mergeBlocks({ ours: oldDocument.content ?? [], base: base.blocks, theirs: theirs.blocks }, blockReaderOf(exportContext, importContext));
  const newDocument = bodyDocumentOf(merged.blocks);
  return {
    baseRevision,
    newDocument,
    isChanged: !isSameJson(oldDocument, newDocument),
    oldBlocks: merged.oldMarkdowns,
    newBlocks: merged.newMarkdowns,
    hunks: diffBlocks(merged.oldMarkdowns, merged.newMarkdowns),
    losses: bodyLossesBetween(oldDocument, newDocument),
    problems: problemsNotIn(base.problems, theirs.problems),
  };
}

type KnownBodyChange = { body: Y.XmlFragment; newDocument: JSONContent; exportContext: BodyExportContext; problems?: MarkdownImportProblem[] };

// 直したあとの文書が決まっているとき（ブロックを足した、表の列を動かした、など）の案。
export function bodyChangeTo({ body, newDocument, exportContext, problems = [] }: KnownBodyChange): BodyChangeProposal {
  const oldDocument = bodyJsonOf(body);
  const markdownsOf = (document: JSONContent) => documentBlockMarkdowns(document, exportContext).map((markdown) => markdown ?? "");
  const [oldBlocks, newBlocks] = [markdownsOf(oldDocument), markdownsOf(newDocument)];
  return {
    baseRevision: bodyRevisionOf(body),
    newDocument,
    isChanged: !isSameJson(oldDocument, newDocument),
    oldBlocks,
    newBlocks,
    hunks: diffBlocks(oldBlocks, newBlocks),
    losses: bodyLossesBetween(oldDocument, newDocument),
    problems,
  };
}

type BlocksRewrite = { blocks: JSONContent[]; markdown: string; exportContext: BodyExportContext; importContext: MarkdownImportContext };

// 続いて並んだブロックを、渡された Markdown のとおりに直す（本文の全体の差し替えと同じ突き合わせを、そのブロックの中だけでする）。
export async function rewrittenBlocks({ blocks, markdown, exportContext, importContext }: BlocksRewrite): Promise<{ blocks: JSONContent[]; problems: MarkdownImportProblem[] }> {
  const theirs = await readMarkdown(markdown, importContext);
  const base = await readMarkdown(documentToMarkdown({ type: "doc", content: blocks }, exportContext), importContext);
  const merged = await mergeBlocks({ ours: blocks, base: base.blocks, theirs: theirs.blocks }, blockReaderOf(exportContext, importContext));
  return { blocks: merged.blocks, problems: problemsNotIn(base.problems, theirs.problems) };
}

// 今の本文に前からあるものは、直したせいではないので、知らせない。
function problemsNotIn(known: MarkdownImportProblem[], problems: MarkdownImportProblem[]): MarkdownImportProblem[] {
  const knownHrefs = new Set(known.map(({ href }) => href));
  return problems.filter(({ href }) => !knownHrefs.has(href));
}

// Markdown を本文のブロックとして読み、読めなかったものも返す。
export async function readMarkdown(markdown: string, importContext: MarkdownImportContext, blockIds: ImportedBlockIds = "keep"): Promise<{ blocks: JSONContent[]; problems: MarkdownImportProblem[] }> {
  const problems: MarkdownImportProblem[] = [];
  const blocks = await markdownToBodyBlocks(markdown, { ...importContext, reportProblem: (problem) => problems.push(problem) }, blockIds);
  return { blocks, problems };
}

// ブロックの並びを、本文に書ける文書にする。本文に入れられないものがあれば、書き始める前に RangeError にする。
export function bodyDocumentOf(blocks: JSONContent[]): JSONContent {
  const document: JSONContent = { type: "doc", content: blocks.length > 0 ? blocks : [{ type: "paragraph" }] };
  documentSchema().nodeFromJSON(document).check();
  return document;
}

export function blockReaderOf(exportContext: BodyExportContext, importContext: MarkdownImportContext): BlockReader {
  // 同じブロックを、組を決めるときと比べるときに何度も書き出すので、控えておく。
  const knownMarkdowns = new WeakMap<JSONContent, string | null>();
  const markdownOf = (block: JSONContent): string | null => {
    const known = knownMarkdowns.get(block);
    if (known !== undefined) {
      return known;
    }
    const markdown = documentBlockMarkdowns({ type: "doc", content: [block] }, exportContext)[0] ?? null;
    knownMarkdowns.set(block, markdown);
    return markdown;
  };
  return { markdownOf, readBack: (block) => markdownToBodyBlocks(markdownOf(block) ?? "", importContext, "keep") };
}

export function isBodyChangeCurrent(body: Y.XmlFragment, proposal: BodyChangeProposal): boolean {
  return bodyRevisionOf(body) === proposal.baseRevision;
}

// 案を本文に書く。案を作ったあとで本文が変わっていれば StaleBodyChangeError（何も書かない）。
export function applyBodyChange(body: Y.XmlFragment, proposal: BodyChangeProposal): void {
  if (!isBodyChangeCurrent(body, proposal)) {
    throw new StaleBodyChangeError();
  }
  writeBodyDocument(body, proposal.newDocument);
}
