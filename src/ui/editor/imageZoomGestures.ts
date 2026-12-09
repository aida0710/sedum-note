// 写真を大きく出す台の上での、拡大・縮小の操作を読む。指 2 本のピンチと、Ctrl＋ホイール（Chromium では、トラックパッドのピンチもこの形で届く）。
// どれだけ拡大・縮小するか（前の時点に対する倍率）と、その中心の画面の位置を渡す。

export type ZoomChange = { ratio: number; clientX: number; clientY: number };

// ホイールを 1px 回したときの拡大の割合（指数）。マウスの 1 刻み（100px 前後）で、およそ 1.2 倍になる。
const WHEEL_ZOOM_PER_PIXEL = 0.002;

type TouchPair = { distance: number; clientX: number; clientY: number };

function touchPairOf(touches: TouchList): TouchPair | null {
  const first = touches[0];
  const second = touches[1];
  if (touches.length !== 2 || !first || !second) {
    return null;
  }
  return {
    distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
    clientX: (first.clientX + second.clientX) / 2,
    clientY: (first.clientY + second.clientY) / 2,
  };
}

// 返した関数で、読むのをやめる。
export function listenForZoomGestures(stage: HTMLElement, onZoom: (change: ZoomChange) => void): () => void {
  let previousPair: TouchPair | null = null;
  const rememberPair = (event: TouchEvent) => {
    previousPair = touchPairOf(event.touches);
  };
  const zoomByPinch = (event: TouchEvent) => {
    const pair = touchPairOf(event.touches);
    if (pair === null || previousPair === null || previousPair.distance === 0) {
      return;
    }
    // ブラウザが、ページごと拡大したり、2 本指でスクロールしたりしないようにする。
    event.preventDefault();
    onZoom({ ratio: pair.distance / previousPair.distance, clientX: pair.clientX, clientY: pair.clientY });
    previousPair = pair;
  };
  const zoomByWheel = (event: WheelEvent) => {
    if (!event.ctrlKey) {
      return;
    }
    // ブラウザが、画面全体を拡大しないようにする。
    event.preventDefault();
    onZoom({ ratio: Math.exp(-event.deltaY * WHEEL_ZOOM_PER_PIXEL), clientX: event.clientX, clientY: event.clientY });
  };
  stage.addEventListener("touchstart", rememberPair, { passive: true });
  stage.addEventListener("touchend", rememberPair, { passive: true });
  stage.addEventListener("touchcancel", rememberPair, { passive: true });
  // 下の 2 つは preventDefault を呼ぶので、passive にしない。
  stage.addEventListener("touchmove", zoomByPinch, { passive: false });
  stage.addEventListener("wheel", zoomByWheel, { passive: false });
  return () => {
    stage.removeEventListener("touchstart", rememberPair);
    stage.removeEventListener("touchend", rememberPair);
    stage.removeEventListener("touchcancel", rememberPair);
    stage.removeEventListener("touchmove", zoomByPinch);
    stage.removeEventListener("wheel", zoomByWheel);
  };
}
