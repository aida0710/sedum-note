// 本文の版。本文の中身（書式も含む）から決まる短い文字で、中身が同じなら、どのデバイスでも同じになる。
// AI が本文を読んだあとで本文が変わったかを、この文字が同じかで見分ける。

import type * as Y from "yjs";
import { bodyJsonOf, comparableJson } from "./documentJson";

export function bodyRevisionOf(body: Y.XmlFragment): string {
  return textFingerprint(comparableJson(bodyJsonOf(body)));
}

// 文字から決まる 53 ビットの値（cyrb53）を、16 進で返す。書き換わったことに気付くためのもので、改ざんを防ぐものではない。
// WebCrypto のハッシュは結果を待つ必要があり、確かめてから書くまでの間に本文が変わりうるので使わない。
function textFingerprint(text: string): string {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(16).padStart(14, "0");
}
