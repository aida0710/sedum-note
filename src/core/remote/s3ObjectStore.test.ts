import { describe, expect, it } from "vitest";
import { isPermanentSyncFailure } from "../sync/syncFailure";
import { S3ObjectStore } from "./s3ObjectStore";

// どの要求も、S3 の形のエラー（403 と、そのエラーコード）で断るストレージ。
function storeRefusingWith(code: string) {
  return new S3ObjectStore(
    { endpoint: "https://s3.example.com", region: "auto", bucket: "notes", prefix: "", accessKeyId: "key", secretAccessKey: "secret" },
    async () => new Response(`<?xml version="1.0"?><Error><Code>${code}</Code></Error>`, { status: 403 }),
  );
}

const failureOf = (request: Promise<unknown>) => request.then(() => null, (error: unknown) => error);

describe("S3ObjectStore が 403 で断られたとき", () => {
  it("要求の時刻が古いだけなら（送る途中でスリープに入ったとき）、認証情報の間違いと分け、自動の同期を止めない", async () => {
    const store = storeRefusingWith("RequestTimeTooSkewed");
    const requests = [() => store.get("vault.json"), () => store.list("records/"), () => store.put("records/abc", new Uint8Array(), { ifAbsent: true })];
    for (const request of requests) {
      const failure = await failureOf(request());
      expect(failure).toMatchObject({ reason: "request_time_skewed" });
      expect(isPermanentSyncFailure(failure)).toBe(false);
    }
  });

  it("認証情報が違うなら、自動の同期を止める", async () => {
    const failure = await failureOf(storeRefusingWith("SignatureDoesNotMatch").get("vault.json"));
    expect(failure).toMatchObject({ reason: "forbidden" });
    expect(isPermanentSyncFailure(failure)).toBe(true);
  });
});
