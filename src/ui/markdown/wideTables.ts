// 見出しの行より列の多い行がある表を、列を落とさずに読む。GFM の決まりでは、見出しの列の数を超えたセルは捨てられる。
// 書いた人（AI など）には、捨てられたことが分からないので、見出しに空の列を足して、一番広い行に合わせる。

import { Marked, type TokenizerThis, Tokenizer, type Tokens } from "marked";

// 表の 1 行のセルの数。両端の「|」と、エスケープした「\|」は数えない。
function cellCountOf(row: string): number {
  const separators = row.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1").match(/(?:\\.|[^\\|])+|\|/g) ?? [];
  return separators.filter((part) => part === "|").length + 1;
}

const withClosingPipe = (row: string): string => (/(^|[^\\])\|\s*$/.test(row) ? row.trimEnd() : `${row.trimEnd()} |`);

// 見出しの列が足りない表の、見出しと区切りの行に列を足した文。足りていれば null。
function withWidenedHeader(table: string): string | null {
  const [header = "", delimiter = "", ...rows] = table.split("\n");
  const missingCount = Math.max(0, ...rows.filter((row) => row.trim() !== "").map(cellCountOf)) - cellCountOf(header);
  return missingCount <= 0
    ? null
    : [withClosingPipe(header) + "  |".repeat(missingCount), withClosingPipe(delimiter) + " --- |".repeat(missingCount), ...rows].join("\n");
}

function readTable(this: TokenizerThis & Tokenizer, source: string): Tokens.Table | false | undefined {
  const table = Tokenizer.prototype.table.call(this, source);
  const widened = table ? withWidenedHeader(table.raw.trimEnd()) : null;
  const widenedTable = widened === null ? undefined : Tokenizer.prototype.table.call(this, `${widened}\n`);
  // raw は、元の文のどこまでを読んだかを表すので、足す前のものにする。
  return table && widenedTable ? { ...widenedTable, raw: table.raw } : table;
}

export function markedReadingWideTables(): Marked {
  return new Marked({ tokenizer: { table: readTable as never } });
}
