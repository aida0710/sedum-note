// AI が渡した Markdown のうち、書いてあったとおりには本文に入らなかったものを、ツールの結果で知らせる文にする。

import type { MarkdownImportProblem } from "../markdown/markdownDocument";

const PROBLEM_TEXTS: Record<MarkdownImportProblem["kind"], (href: string) => string> = {
  externalImage: (href) => `the image ${href} was written as a plain link, because images on the web are not loaded into notes`,
  unresolvedImage: (href) => `the image ${href} was written as a plain link, because there is no attachment with that address`,
  unknownAttachment: (href) => `there is no attachment with the address ${href}`,
  missingNote: (href) => `there is no note with the address ${href}`,
};

export function markdownWarnings(problems: MarkdownImportProblem[]): string[] {
  return [...new Set(problems.map(({ kind, href }) => PROBLEM_TEXTS[kind](href)))];
}
