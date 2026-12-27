// 変更するツールの、やり直しの呼び出しの扱い。
//
// クライアントは、応答を待つのを途中でやめて、同じ呼び出しをやり直すことがある。アプリの側では前の呼び出しが動き続けているので、
// やり直しをもう一度動かすと、同じ追記が 2 回入る。待つのをやめたと思われる呼び出しは覚えておき、同じ呼び出しには前の結果を返す。

// これより長く待たせたら、クライアントが待つのをやめたかもしれないとみなす。よくある時間切れ（30 秒と 60 秒）より短くする。
const LIKELY_ABANDONED_MILLISECONDS = 25_000;
// 待つのをやめたと思われる呼び出しの結果を、覚えておく時間。
const REMEMBERED_MILLISECONDS = 10 * 60 * 1_000;

export type McpToolCall = {
  clientId: string;
  toolName: string;
  toolArguments: Record<string, unknown>;
  // 届いた時刻（1970 年からのミリ秒）。
  receivedAt: number;
};

type RememberedCall = {
  result: Promise<unknown>;
  // 最後に来た同じ呼び出しの、届いた時刻。その呼び出しがどれだけ待ったかで、結果が届いたかを見積もる。
  lastReceivedAt: number;
  // まだ動いていれば null。
  finishedAt: number | null;
};

export class RetriedCalls {
  readonly #now: () => number;
  readonly #remembered = new Map<string, RememberedCall>();

  constructor(now: () => number) {
    this.#now = now;
  }

  // やり直しなら、work を動かさずに前の呼び出しの結果を返す（isRepeated）。同じ結果を返すのは、届いたと思われるまで。
  // そのあとの同じ呼び出しは、もう一度行いたいものとして動かす。
  async run<Result>(call: McpToolCall, work: () => Promise<Result>): Promise<{ result: Result; isRepeated: boolean }> {
    this.#forgetExpired();
    const key = keyOf(call);
    const earlier = this.#remembered.get(key);
    if (earlier && earlier.finishedAt !== null) {
      this.#remembered.delete(key);
      return { result: await earlier.result as Result, isRepeated: true };
    }
    // ほとんど同時に来た同じ呼び出しは、やり直しではなく、2 回行いたいもの。
    if (earlier && call.receivedAt - earlier.lastReceivedAt >= LIKELY_ABANDONED_MILLISECONDS) {
      earlier.lastReceivedAt = call.receivedAt;
      return { result: await earlier.result as Result, isRepeated: true };
    }
    const result = work();
    const remembered: RememberedCall = { result, lastReceivedAt: call.receivedAt, finishedAt: null };
    this.#remembered.set(key, remembered);
    const isSucceeded = await result.then(() => true, () => false);
    remembered.finishedAt = this.#now();
    const isLikelyDelivered = remembered.finishedAt - remembered.lastReceivedAt < LIKELY_ABANDONED_MILLISECONDS;
    if ((!isSucceeded || isLikelyDelivered) && this.#remembered.get(key) === remembered) {
      this.#remembered.delete(key);
    }
    return { result: await result, isRepeated: false };
  }

  #forgetExpired(): void {
    for (const [key, { finishedAt }] of this.#remembered) {
      if (finishedAt !== null && this.#now() - finishedAt >= REMEMBERED_MILLISECONDS) {
        this.#remembered.delete(key);
      }
    }
  }
}

// 項目の順番が違うだけの引数は、同じ呼び出しに数える。
function keyOf({ clientId, toolName, toolArguments }: McpToolCall): string {
  return JSON.stringify([clientId, toolName, toolArguments], (_name, value: unknown) =>
    (typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => (left < right ? -1 : 1))) : value));
}
