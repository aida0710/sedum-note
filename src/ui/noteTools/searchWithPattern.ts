// 正規表現での検索を別のスレッドで動かし、決めた時間で終わらなければ止める。

import { NoteToolError } from "./noteTool";
import type { PatternMatch, PatternSearch } from "./patternMatches";

// 数千件のメモでも、ふつうの式なら 1 秒もかからない。これを超えたら、終わらない書き方の式として止める。
const PATTERN_SEARCH_TIMEOUT_MILLISECONDS = 5_000;

export function searchWithPattern(search: PatternSearch): Promise<PatternMatch[]> {
  const worker = new Worker(new URL("./patternSearchWorker.ts", import.meta.url), { type: "module" });
  return new Promise<PatternMatch[]>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new NoteToolError("the pattern took too long to run and was stopped; write it without repeats inside repeats, such as (a+)+")),
      PATTERN_SEARCH_TIMEOUT_MILLISECONDS,
    );
    worker.onmessage = (event: MessageEvent<PatternMatch[]>) => {
      clearTimeout(timer);
      resolve(event.data);
    };
    worker.onerror = (event) => {
      clearTimeout(timer);
      reject(new Error(`the pattern search failed: ${event.message}`));
    };
    worker.postMessage(search);
  }).finally(() => worker.terminate());
}
