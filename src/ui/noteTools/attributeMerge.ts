// ノードの属性の 3 方向の突き合わせ。AI が渡した Markdown には、Markdown に無い属性（列の幅、背景色など）が出てこない。
//   ours    今の本文のもの
//   base    今の本文を Markdown にして読み直したもの（Markdown に無い属性は、ここで落ちている）
//   theirs  AI が渡した Markdown を読んだもの
// base と theirs が同じ属性は AI が触っていないので ours のまま残し、違う属性だけを theirs にする。

import type { JSONContent } from "@tiptap/core";
import { isSameJson } from "./documentJson";

type Attributes = NonNullable<JSONContent["attrs"]>;

export type ThreeWay<Value> = { ours: Value; base: Value; theirs: Value };

export function mergeAttributes({ ours, base, theirs }: ThreeWay<JSONContent["attrs"]>): Attributes {
  const merged: Attributes = {};
  for (const name of new Set([...Object.keys(ours ?? {}), ...Object.keys(base ?? {}), ...Object.keys(theirs ?? {})])) {
    const isUntouched = isSameJson(base?.[name], theirs?.[name]);
    const value: unknown = isUntouched ? ours?.[name] : theirs?.[name];
    if (value !== undefined) {
      merged[name] = value;
    }
  }
  return merged;
}
