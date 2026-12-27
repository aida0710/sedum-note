// 正規表現で、メモの題と本文を探す。書き方によっては終わらないほど時間がかかるので、別のスレッド（patternSearchWorker.ts）で動かす。

export type SearchedText = { noteId: string; title: string; plainText: string };
export type PatternSearch = { pattern: string; caseSensitive: boolean; texts: SearchedText[] };
// 当たったメモと、本文で最初に当たった所（題だけで当たったら null）。
export type PatternMatch = { noteId: string; inBody: { index: number; length: number } | null };

// u は絵文字のような文字を 1 文字として扱うため、m は ^ と $ を行ごとに当てるため。
const regexOf = ({ pattern, caseSensitive }: Pick<PatternSearch, "pattern" | "caseSensitive">): RegExp => new RegExp(pattern, caseSensitive ? "mu" : "imu");

// 正規表現として読めなければ、その理由。読めれば null。
export function patternProblem(pattern: string): string | null {
  try {
    regexOf({ pattern, caseSensitive: true });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function findPatternMatches({ texts, ...pattern }: PatternSearch): PatternMatch[] {
  const regex = regexOf(pattern);
  return texts.flatMap(({ noteId, title, plainText }) => {
    const found = regex.exec(plainText);
    if (found === null && !regex.test(title)) {
      return [];
    }
    return [{ noteId, inBody: found === null ? null : { index: found.index, length: found[0].length } }];
  });
}
