// 外のページを、OS のブラウザ（メールのリンクはメールのアプリ）で開く。アプリ（Tauri）の中からは、capabilities で許した種類
// （https・http・mailto）だけが開ける。本文や AI の答えのリンクは、呼ぶ側が shared/openableWebLinkUrl.ts で同じ種類に絞る。

import { openUrl } from "@tauri-apps/plugin-opener";
import { isRunningInTauri } from "./runtime";

export async function openExternalUrl(url: string): Promise<void> {
  if (isRunningInTauri()) {
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}
