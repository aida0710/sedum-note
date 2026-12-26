// Web 版で、メモを保存しているブラウザの領域を自動で消さないよう、ブラウザに頼む。
// 頼まないと、デバイスの空き容量が足りなくなったときに、ブラウザがサイトのデータを知らせずに消すことがある。同期も
// バックアップもしていなければ、メモは戻せない。アプリ（Tauri）の保存はブラウザの整理の対象ではないので、頼まない。

import { isRunningInTauri } from "./runtime";

// ブラウザが断ることもあるが、使い続けるうちに認めることがあるので、認められるまでは呼ばれるたびに頼む。
export async function requestPersistentStorage(): Promise<void> {
  // http で開いたページなど、ブラウザがこの仕組みを出さない所では navigator.storage が無い。
  const storage = navigator.storage as StorageManager | undefined;
  if (isRunningInTauri() || storage?.persist === undefined || await storage.persisted()) {
    return;
  }
  await storage.persist();
}
