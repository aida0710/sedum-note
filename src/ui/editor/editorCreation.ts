// エディタを作って、部品が画面にある間だけ持つ（tiptap の useEditor の代わり）。
//
// tiptap の useEditor は、最初の描画の中でエディタを作り、1 ミリ秒たっても部品が画面に出ていなければ、そのエディタを
// 片付ける（描画が捨てられたときに、エディタを残さないため）。起動した直後などで描画から画面に出るまでに時間がかかると、
// 画面に出る前に片付けられ、その描画が持っている片付け済みのエディタを effect が触って例外になる（commands や view を
// 読むと投げる）。例外は画面全体を落とすので、ロックを解除した直後に画面が空になっていた。待つ時間は変えられない。
//
// ここでは、同じく最初の描画の中で作る（作るタイミングを変えると、開いた直後に位置を戻す処理などの順番が変わる）。
// 捨てられた描画のエディタを片付けるまでの時間だけを、画面に出るのを待ち切れる長さにする。

import { Editor, type EditorOptions } from "@tiptap/react";
import { useEffect, useState } from "react";

// 作ったエディタの部品が、この時間たっても画面に出なければ、捨てられた描画のものとして片付ける。
// 描画から画面に出るまでは、遅いマシンの起動の直後でも数秒なので、それより十分に長くする。
const ABANDONED_EDITOR_GRACE_MILLISECONDS = 60_000;

type OwnedEditor = { editor: Editor; pendingDestroy: ReturnType<typeof setTimeout> | null };

export function useOwnedEditor(options: Partial<EditorOptions>): Editor {
  const [owned] = useState<OwnedEditor>(() => {
    const editor = new Editor(options);
    return { editor, pendingDestroy: setTimeout(() => editor.destroy(), ABANDONED_EDITOR_GRACE_MILLISECONDS) };
  });
  useEffect(() => {
    // 画面に出た（か、開発中の React が effect をやり直した）ので、片付けの予約を取り消す。
    if (owned.pendingDestroy !== null) {
      clearTimeout(owned.pendingDestroy);
      owned.pendingDestroy = null;
    }
    return () => {
      // すぐには片付けない。開発中の React（StrictMode）は、effect を片付けた直後にもう一度流す。
      owned.pendingDestroy = setTimeout(() => owned.editor.destroy(), 0);
    };
  }, [owned]);
  return owned.editor;
}
