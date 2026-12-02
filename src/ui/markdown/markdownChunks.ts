// 長い Markdown を、ブロックの切れ目で区切る。Markdown の解析は、段落ごとに残りの文字全体を調べ直すので、
// 全体を一度に渡すと、かかる時間が長さの 2 乗で伸びる（3MB で数分）。区切って渡せば、長さに比例する。
// 区切っても解析の結果が変わらない所でだけ切る。変わるかもしれない書き方がある文書は、区切らずに返す。

// 1 つの区切りに入れる行数の目安。これより小さいと区切りの数だけ手間が増え、大きいと 2 乗の伸びが効いてくる。
const LINES_PER_CHUNK = 400;

// コードの囲みの始まりと終わり（``` か ~~~）。
const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/;
// 数式のブロックの囲み。
const MATH_FENCE_PATTERN = /^ {0,3}\$\$/;
// リストの項目の先頭。前の区切りのリストから続く番号や、同じリストの続きかもしれないので、ここでは切らない。
const LIST_ITEM_PATTERN = /^(?:[-*+]|\d+[.)])(?:\s|$)/;
// 文書のどこからでも参照される、リンクの定義（[名前]: URL）。脚注の定義（[^名前]: 文）は、あとで文書全体から拾うので含めない。
const LINK_DEFINITION_PATTERN = /^ {0,3}\[(?!\^)[^\]\n]+\]:\s/m;
// 空行で終わらない HTML のブロック（pre・script・style・textarea、コメント、処理命令、CDATA）。
const UNBOUNDED_HTML_PATTERN = /^ {0,3}<(?:pre|script|style|textarea)\b|<!--|<\?|<!\[CDATA\[/im;

function startsBlockIndependentOfPreviousLines(line: string): boolean {
  // 字下げ・引用・表・HTML で始まる行は、前のブロックの続きになりうる。
  return line !== "" && !/^[\s>|<]/.test(line) && !LIST_ITEM_PATTERN.test(line);
}

export function splitMarkdownAtBlockBoundaries(markdown: string, linesPerChunk: number = LINES_PER_CHUNK): string[] {
  if (LINK_DEFINITION_PATTERN.test(markdown) || UNBOUNDED_HTML_PATTERN.test(markdown)) {
    return [markdown];
  }
  const lines = markdown.split("\n");
  const chunks: string[] = [];
  let chunkStart = 0;
  let openFence: string | null = null;
  let insideMath = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const isBoundary = openFence === null && !insideMath && index - chunkStart >= linesPerChunk
      && (lines[index - 1] ?? "").trim() === "" && startsBlockIndependentOfPreviousLines(line);
    if (isBoundary) {
      chunks.push(lines.slice(chunkStart, index).join("\n"));
      chunkStart = index;
    }
    const fence = FENCE_PATTERN.exec(line)?.[1] ?? null;
    if (openFence === null && !insideMath && fence !== null) {
      openFence = fence;
    } else if (openFence !== null && fence !== null && fence[0] === openFence[0] && fence.length >= openFence.length && line.trim() === fence) {
      openFence = null;
    } else if (openFence === null && MATH_FENCE_PATTERN.test(line)) {
      // 1 行に収まった数式（$$ … $$）は、開いて閉じる。
      const closesOnSameLine = line.trim().length > 2 && line.trim().endsWith("$$");
      insideMath = closesOnSameLine ? insideMath : !insideMath;
    }
  }
  chunks.push(lines.slice(chunkStart).join("\n"));
  return chunks;
}
