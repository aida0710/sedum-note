// Web 版のために、同期先に入れてもらう CORS の設定。この画面の origin から、条件付き PUT と ETag の読み取りが
// できるようにする。DELETE は、つなぐときに条件付き書き込みを確かめた試しのオブジェクトを消すのに使う。
// アプリは、アプリの側から送るので、この設定は要らない。

// S3 互換ストレージのバケットに入れる規則。
export function corsRuleJson(currentOrigin: string): string {
  return JSON.stringify([{
    AllowedOrigins: [currentOrigin],
    AllowedMethods: ["GET", "PUT", "HEAD", "DELETE"],
    AllowedHeaders: ["*"],
    ExposeHeaders: ["ETag"],
    MaxAgeSeconds: 3600,
  }], null, 2);
}

// WebDAV サーバーに返してもらうヘッダー。設定の書き方はサーバーごとに違うので、返すヘッダーそのもので示す。
// 許可するメソッドとヘッダーは、webDavObjectStore.ts が送るもの。
export function webDavCorsHeaders(currentOrigin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": currentOrigin,
    "Access-Control-Allow-Methods": "GET, PUT, DELETE, PROPFIND, MKCOL",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Depth, If-Match, If-None-Match",
    "Access-Control-Expose-Headers": "ETag",
  };
}
