// 長い一覧の行を、上から少しずつ描く。並びの終わりに置いた印が、見えている所に近づいたら続きを足す。
// 検索の結果は、1 文字打つたびに何千件も並び直すことがある。全部の行を描くと、打った文字が出るまで待つことになる。

import { type RefCallback, useCallback, useState } from "react";

// 一度に足す行の数。画面の高さ（820px で 20 行ほど）より十分多く、描く時間が気にならない数にした。
const ROWS_PER_STEP = 60;
// 終わりの印が、見えている所からこの距離に入ったら足す。速く送っても、空の所が見えないようにする。
const LOOKAHEAD_MARGIN = "800px";

type GrowingRowCountInput = {
  // 並びを見分ける文字。変わったら（検索の言葉を打ったとき）、最初の数から描き直す。
  listKey: string;
  // 一覧が並ぶ、縦に送れる枠のセレクター。
  scrollAreaSelector: string;
};

type GrowingRowCount = {
  shownCount: number;
  // 終わりの印の要素に渡す。足したあとも見えていればもう一度知らせが来るよう、印には shownCount を key に付ける。
  endMark: RefCallback<HTMLElement>;
};

export function useGrowingRowCount({ listKey, scrollAreaSelector }: GrowingRowCountInput): GrowingRowCount {
  const [grown, setGrown] = useState({ listKey, count: ROWS_PER_STEP });
  const shownCount = grown.listKey === listKey ? grown.count : ROWS_PER_STEP;
  const endMark = useCallback((element: HTMLElement | null) => {
    if (element === null) {
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setGrown({ listKey, count: shownCount + ROWS_PER_STEP });
      }
    }, { root: element.closest(scrollAreaSelector), rootMargin: LOOKAHEAD_MARGIN });
    observer.observe(element);
    return () => observer.disconnect();
  }, [listKey, scrollAreaSelector, shownCount]);
  return { shownCount, endMark };
}
