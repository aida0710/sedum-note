// 写真の下の角の持ち手（右寄せの写真は左下、ほかは右下）をドラッグして、写真の幅を変える。ドラッグの間は画面の幅だけを直接変え、離したときに 1 回だけ
// 本文の属性（width）に書く（動かすたびに書くと、取り消しの段と同期の記録が細かく増えるため）。

import type { PointerEvent as ReactPointerEvent } from "react";

// 写真の幅の、いちばん小さい値（px）。これより小さいと、何の写真か分からなくなる。
export const MIN_IMAGE_WIDTH = 80;

// 写真の配置。列の左に寄せる、中央に置く、右に寄せる。
export const IMAGE_ALIGNMENTS = ["left", "center", "right"] as const;
export type ImageAlignment = (typeof IMAGE_ALIGNMENTS)[number];

// 持ち手を右へ 1px 動かしたときに、写真の幅を何 px 変えるか。持ち手のある端が、指に付いてくる値にする。
//   center: 写真は中央に置くので、右の端を指に合わせるには、動かした分の 2 倍だけ幅を変える。
//   left: 左の端が動かないので、動かした分だけ変える。
//   right: 右の端が動かず、持ち手は左下にあるので、左へ動かした分だけ広げる。
const WIDTH_CHANGE_PER_POINTER_PIXEL: Record<ImageAlignment, number> = { center: 2, left: 1, right: -1 };

type ImageResizeInput = {
  image: HTMLImageElement | null;
  alignment: ImageAlignment;
  // 決まった幅（px）。本文の幅いっぱいまで広げたときは null（幅を決めず、本文に合わせる）。
  onCommit: (width: number | null) => void;
};

// 持ち手の pointerdown で呼ぶ。
export function startImageResize(event: ReactPointerEvent<HTMLElement>, { image, alignment, onCommit }: ImageResizeInput): void {
  const frame = image?.closest<HTMLElement>(".attachment-image");
  // 写真のブロックが入っている列（本文、段組みの段）の幅。これより広くはしない。
  const columnWidth = frame?.parentElement?.clientWidth;
  if (!image || !frame || !columnWidth) {
    return;
  }
  // 押しても、エディタに写真を選ばせず、ドラッグで写真を動かす操作も始めさせない。
  event.preventDefault();
  event.stopPropagation();
  const draggableBlock = frame.closest<HTMLElement>("[draggable=true]");
  draggableBlock?.setAttribute("draggable", "false");
  frame.classList.add("sized");
  const startX = event.clientX;
  const startWidth = image.getBoundingClientRect().width;
  let width = startWidth;
  // 画面の幅は、描くたびに 1 回だけ変える。pointermove は描く回数より多く届くことがあり（WebKit など）、届くたびに
  // 変えると、そのたびに本文の並びを計算し直して重くなる。
  let pendingFrame: number | null = null;
  const applyWidth = () => {
    pendingFrame = null;
    image.style.width = `${width}px`;
  };
  const resize = (moveEvent: PointerEvent) => {
    width = Math.min(Math.max(startWidth + (moveEvent.clientX - startX) * WIDTH_CHANGE_PER_POINTER_PIXEL[alignment], MIN_IMAGE_WIDTH), columnWidth);
    pendingFrame ??= requestAnimationFrame(applyWidth);
  };
  // 指はすぐに小さな持ち手の外へ出るので、動きと離したことは画面全体で受ける。
  const finish = () => {
    window.removeEventListener("pointermove", resize);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    if (pendingFrame !== null) {
      cancelAnimationFrame(pendingFrame);
      applyWidth();
    }
    draggableBlock?.setAttribute("draggable", "true");
    onCommit(width >= columnWidth - 1 ? null : Math.round(width));
  };
  window.addEventListener("pointermove", resize);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
}
