// 入力を直したら、前に送ったときの誤りの表示を消す。消さないと、直したあとも次に送るまで誤りが出たままになり、
// まだ直っていないように見える。
//
// forgetProblems は、そのフォームが持つ誤り（useAsyncAction の失敗と、送る前の確かめの誤り）を全部消す。
// editedValues は、利用者が入れる値（欄の文字、選んだファイル）。

import { useEffect, useRef } from "react";

export function useForgetProblemsOnEdit(forgetProblems: () => void, editedValues: readonly unknown[]): void {
  const forget = useRef(forgetProblems);
  forget.current = forgetProblems;
  const hasRenderedBefore = useRef(false);
  useEffect(() => {
    // 最初の描画は、値が変わったのではない。
    if (hasRenderedBefore.current) {
      forget.current();
    }
    hasRenderedBefore.current = true;
    // 見張る値は呼ぶ側が決める。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, editedValues);
}
