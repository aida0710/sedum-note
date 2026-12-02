// エディタの view（画面の上の本文）が付いているかを確かめる・付くのを待つ。
//
// tiptap のエディタは、view を持たない間（画面に付ける前と、片付けて外したあと）も editor.view を返すが、それは代わりの物で、
// 用意していない属性（dom、hasFocus、focus など）を読むと例外を投げる。React の effect は、エディタを作り直して
// 古い方を片付けたあとに、古いエディタを持ったまま走ることがある。そこで view を読むと画面全体が落ちる
// （ロックを解除した直後に、まれに画面が空になっていた）。

import type { Editor } from "@tiptap/react";

export function isEditorViewMounted(editor: Editor): boolean {
  try {
    // view が無ければ、ここで投げる（view があるかを直接たずねる属性は、tiptap に無い）。
    return editor.view.dom !== null;
  } catch {
    return false;
  }
}

// view が付いていれば、すぐ run を呼ぶ。付いていなければ、付いたときに 1 回呼ぶ。
// run が返した片付けと、付くのを待つことの取り消しを、まとめて返す（effect の片付けとして返せる）。
export function whenEditorViewMounted(editor: Editor, run: () => (() => void) | void): () => void {
  let cleanUp: (() => void) | void;
  const start = () => {
    editor.off("mount", start);
    cleanUp = run();
  };
  if (isEditorViewMounted(editor)) {
    start();
  } else {
    editor.on("mount", start);
  }
  return () => {
    editor.off("mount", start);
    cleanUp?.();
  };
}
