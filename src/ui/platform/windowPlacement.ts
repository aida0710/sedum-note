// 最初のウィンドウの位置と大きさを覚えるかどうかの設定を、アプリの側（src-tauri/src/window_placement.rs）へ伝える。

import { invoke } from "@tauri-apps/api/core";

export function applyRememberWindowPlacementSetting(enabled: boolean): Promise<void> {
  return invoke("set_remember_window_placement", { enabled });
}
