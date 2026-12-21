import { describe, expect, it } from "vitest";
import type { ObjectStore, StorageRequestSender } from "./objectStore";
import { S3ObjectStore } from "./s3ObjectStore";
import { WebDavObjectStore } from "./webDavObjectStore";

// 応答は始まったが、本文の途中で回線が切れた。アプリの通信（plugin-http）は、Error でなく文字列を投げる。
const loseConnectionInBody: StorageRequestSender = async () => new Response(
  new ReadableStream({ pull: (controller) => controller.error("error decoding response body") }),
  { headers: { ETag: '"etag"' } },
);

const stores: Array<[string, ObjectStore]> = [
  ["S3", new S3ObjectStore({ endpoint: "https://s3.example.com", region: "auto", bucket: "notes", prefix: "", accessKeyId: "key", secretAccessKey: "secret" }, loseConnectionInBody)],
  ["WebDAV", new WebDavObjectStore({ kind: "webdav", url: "https://dav.example.com/notes/", username: "me", password: "password" }, loseConnectionInBody)],
];

describe.each(stores)("%s の応答を受け取る途中で回線が切れたとき", (_name, store) => {
  it("記録の取得も一覧も、同期先に届かなかったときと同じ失敗になる", async () => {
    await expect(store.get("records/abc")).rejects.toMatchObject({ name: "ObjectStoreError", reason: "unreachable" });
    await expect(store.list("records/")).rejects.toMatchObject({ name: "ObjectStoreError", reason: "unreachable" });
  });
});
