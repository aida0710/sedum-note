// 正規表現でメモを探す、別のスレッド（ワーカー）の入口。

import { findPatternMatches, type PatternMatch, type PatternSearch } from "./patternMatches";

self.onmessage = (event: MessageEvent<PatternSearch>) => {
  self.postMessage(findPatternMatches(event.data) satisfies PatternMatch[]);
};
