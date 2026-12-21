// アプリを終了して、開き直す（src-tauri/src/relaunch.rs）。デスクトップのアプリにだけある。

import { invoke } from "@tauri-apps/api/core";

export function relaunchApp(): Promise<void> {
  return invoke("relaunch_app");
}
