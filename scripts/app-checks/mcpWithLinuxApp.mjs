// 組み立てた Linux のアプリの MCP の窓口へ、本物の HTTP で要求を送って確かめる。手で流す確認の道具。
//
// 前提: scripts/app-checks/linux/build-app.sh のあと run-built-app-driver.sh（tauri-driver が 127.0.0.1:14444）。
// 使い方: node scripts/app-checks/mcpWithLinuxApp.mjs <画像を置くフォルダ>
//
// 確かめること:
//   1. 設定で有効にすると窓口が開き、トークンなし・違うトークン・Web ページからの要求（Origin つき）を断る
//   2. MCP の手順（server/discover、tools/list、tools/call）で、メモの作成・検索・読み取り・書き換え・ゴミ箱が通る
//      以前の版の手順（initialize）でも、同じツールを使える
//   3. 同時に送った要求と、大きな添付が通り、メモと添付をリソースとしても読める
//   4. 有効のまま設定（完全な削除を許す、トークンの作り直し、ポート）を変えると、窓口に反映される
//   5. 「毎回確認」にした操作は、画面のカードで許可したときだけ行われる
//   6. クライアントを足すと、別のトークンと別の許可（読み取り専用）でつながり、削除するとつながらなくなる
//   7. 窓の最小化を頼んだあとも応答が返る（Xvfb には窓の管理が無いので、実際に最小化されているかは分からない）
//   8. アプリをロックすると「ロック中」と答え、アプリを開き直してもロックを解除するまで変わらない。解除すると、同じトークンで使える

import { writeFileSync } from "node:fs";
import { connect } from "node:net";
import { PASSPHRASE } from "./checkDevices.mjs";
import { WebDriverSession } from "./webDriverSession.mjs";

const outputDirectory = process.argv[2];
const DEFAULT_PORT = 47821;
const CHANGED_PORT = 47822;
// 前の版の窓口が断っていた大きさ（要求は base64 で 1/3 ほど増える）。
const LARGE_FILE_BYTES = 20 * 1024 * 1024;
// 画面で変えたことが、窓口に届くまでの上限。
const CHANGE_LIMIT_MILLISECONDS = 30_000;
let port = DEFAULT_PORT;
const endpointUrl = () => `http://127.0.0.1:${port}/mcp`;
const PROTOCOL_VERSION = "2026-07-28";

const app = await WebDriverSession.start("http://127.0.0.1:14444", { browserName: "wry", "tauri:options": { application: "/app/sedum-note" } });
const execute = (script) => app.command("POST", "/execute/sync", { script, args: [] });
// 確認のダイアログに同じ名前のボタンがあるときは、withinXPath で囲みを指す。
const clickButton = async (text, withinXPath = "") => app.click(await app.waitForXPath(`${withinXPath}//button[normalize-space()='${text}']`, 30_000));
const DIALOG = "//*[@role='dialog' or @role='alertdialog']";
const lastClientXPath = "(//details[contains(@class, 'mcp-client')])[last()]";
// 選択欄は、WebKitGTK の一覧を開かずに値を入れる（React が気付くよう、値の設定はブラウザの元の処理を通す）。
const chooseOption = (selector, value) => execute(`
  const select = document.querySelector(${JSON.stringify(selector)});
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(value)});
  select.dispatchEvent(new Event("change", { bubbles: true }));`);
const shownTokens = async () => [...(await execute(`return document.querySelector(".settings").innerText`)).matchAll(/Bearer ([0-9a-f]{64})/g)].map((match) => match[1]);
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// 接続だけを試し、つながったか、断られた理由（ECONNREFUSED など）を返す。
const connectionTo = (portToTry) => new Promise((resolve) => {
  const socket = connect({ host: "127.0.0.1", port: portToTry });
  socket.once("connect", () => { socket.destroy(); resolve("connected"); });
  socket.once("error", (error) => resolve(error.code));
});

let nextId = 1;
async function post(method, params, { token, extraHeaders = {} }) {
  const headers = {
    "Content-Type": "application/json", Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": PROTOCOL_VERSION, "Mcp-Method": method, ...extraHeaders,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const requestedName = method === "resources/read" ? params.uri : params.name;
  if (requestedName) {
    headers["Mcp-Name"] = requestedName;
  }
  const meta = { "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION, "io.modelcontextprotocol/clientInfo": { name: "sedum-note-check", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
  const response = await fetch(endpointUrl(), { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params: { ...params, _meta: meta } }) });
  const text = await response.text();
  return { status: response.status, message: text === "" ? null : JSON.parse(text) };
}
// 以前の版の要求。版は、つないだあとのヘッダーだけで名乗る。
async function postAsLegacyClient(method, params, { token, version }) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}`, ...(version ? { "MCP-Protocol-Version": version } : {}) };
  const response = await fetch(endpointUrl(), { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }) });
  return (await response.json()).result;
}
function expect(condition, description) {
  if (!condition) {
    throw new Error(`failed: ${description}`);
  }
  console.log(`ok: ${description}`);
}
// 画面で変えたことが窓口に届くまでの時間は、設定の保存にかかる時間（ディスクの速さ）で変わるので、そうなるまで確かめ直す。
async function expectSoon(isMet, description) {
  const startedAt = Date.now();
  while (!(await isMet().catch(() => false)) && Date.now() - startedAt < CHANGE_LIMIT_MILLISECONDS) {
    await pause(100);
  }
  // 応答が返らずに待たされたあとの成功は、成功に数えない。
  const elapsed = Date.now() - startedAt;
  expect(elapsed < CHANGE_LIMIT_MILLISECONDS, `${description} (${elapsed} ms)`);
}

try {
  // コンテナの言語は英語なので、道具が使う日本語の文言にそろえる。
  await app.waitForXPath("//input[@type='password']", 30_000);
  await app.reloadInJapanese();
  await pause(3_000);
  await app.type(await app.waitForXPath("//input[@id='setup-passphrase']", 30_000), PASSPHRASE);
  await app.type(await app.find("#setup-passphrase-confirm"), PASSPHRASE);
  await clickButton("作成");
  // MCP の欄は、設定の AI のページにある。
  await app.click(await app.waitForXPath("//button[@aria-label='設定']", 60_000));
  await app.click(await app.waitForXPath("//nav[@aria-label='設定のページ']//button[normalize-space(.)='AI']", 30_000));
  await app.click(await app.waitForXPath("//input[@id='mcp-enabled']", 30_000));
  await clickButton("トークンを表示");
  await pause(1_000);
  let [token] = await shownTokens();
  expect(Boolean(token), "the settings screen shows a 256-bit token");
  writeFileSync(`${outputDirectory}/mcp-settings.png`, await app.screenshotPng());

  // 1. 断るもの。
  expect((await post("server/discover", {}, {})).status === 401, "a request without a token is refused with 401");
  expect((await post("server/discover", {}, { token: "0".repeat(64) })).status === 401, "a wrong token is refused with 401");
  expect((await post("server/discover", {}, { token, extraHeaders: { Origin: "https://example.com" } })).status === 403, "a request from a web page (with Origin) is refused with 403");
  expect((await fetch(endpointUrl(), { headers: { Authorization: `Bearer ${token}` } })).status === 405, "GET is refused with 405");

  // 2. MCP の手順。
  const discovered = await post("server/discover", {}, { token });
  expect(discovered.status === 200 && discovered.message.result.supportedVersions.includes(PROTOCOL_VERSION), "server/discover answers with the supported version");
  const tools = (await post("tools/list", {}, { token })).message.result.tools.map((tool) => tool.name);
  expect(tools.includes("create_note") && tools.includes("replace_note_body") && !tools.includes("delete_note_permanently"), `tools/list returns the note tools (${tools.length}), without permanent deletion by default`);
  const callTool = async (name, toolArguments) => {
    const { status, message } = await post("tools/call", { name, arguments: toolArguments }, { token });
    if (status !== 200 || message.result.isError) {
      throw new Error(`${name} failed: ${JSON.stringify(message)}`);
    }
    return JSON.parse(message.result.content[0].text);
  };
  const created = await callTool("create_note", { title: "MCP から作ったメモ", markdown: "## 見出し\n\n本文です。" });
  const found = await callTool("search_notes", { query: "本文です" });
  expect(found.notes.some((note) => note.noteId === created.noteId), "a note created through MCP is found by search");
  await app.waitForXPath("//button[contains(., 'MCP から作ったメモ')]", 15_000);
  console.log("ok: the created note appears in the app window");
  await callTool("replace_note_body", { noteId: created.noteId, markdown: "書き換えた本文", bodyRevision: created.bodyRevision });
  await callTool("append_to_note", { noteId: created.noteId, markdown: "- 追記した行" });
  const read = await callTool("get_note", { noteId: created.noteId });
  expect(read.markdown.includes("書き換えた本文") && read.markdown.includes("- 追記した行"), "the body can be replaced, appended to and read back");
  expect((await callTool("move_notes_to_trash", { noteIds: [created.noteId] })).notes[0].inTrash === true, "a note can be moved to the trash");
  expect((await callTool("restore_notes_from_trash", { noteIds: [created.noteId] })).notes[0].inTrash === false, "and restored");

  const legacyVersion = "2025-06-18";
  const initialized = await postAsLegacyClient("initialize", { protocolVersion: legacyVersion, capabilities: {}, clientInfo: { name: "sedum-note-check", version: "1" } }, { token });
  const legacyRead = await postAsLegacyClient("tools/call", { name: "get_note", arguments: { noteId: created.noteId } }, { token, version: legacyVersion });
  expect(initialized.protocolVersion === legacyVersion && legacyRead.structuredContent.title === "MCP から作ったメモ", "a client that starts with initialize can use the same tools");

  // 3. 同時の要求、大きな添付、リソース。
  const appendedLines = Array.from({ length: 8 }, (_, index) => `同時に足した行 ${index}`);
  const answers = await Promise.all(appendedLines.flatMap((line) => [callTool("append_to_note", { noteId: created.noteId, markdown: line }), callTool("search_notes", { query: "追記した行" })]));
  const afterAppending = (await callTool("get_note", { noteId: created.noteId })).markdown;
  expect(answers.length === 16 && appendedLines.every((line) => afterAppending.split(line).length === 2), "requests sent at the same time are all answered, and every line is appended once");
  const largeFile = Buffer.alloc(LARGE_FILE_BYTES, "sedum");
  const uploadStartedAt = Date.now();
  const attached = await callTool("add_attachment", { noteId: created.noteId, fileName: "large.bin", base64: largeFile.toString("base64") });
  expect(attached.byteLength === LARGE_FILE_BYTES, `a file of ${LARGE_FILE_BYTES} bytes can be attached (${Date.now() - uploadStartedAt} ms)`);
  const smallFile = await callTool("add_attachment", { noteId: created.noteId, fileName: "表.csv", text: "a,b" });
  const { resources } = (await post("resources/list", {}, { token })).message.result;
  expect(resources.length === 1 && resources[0].name === "MCP から作ったメモ", "resources/list returns the note");
  const noteResource = (await post("resources/read", { uri: resources[0].uri }, { token })).message.result.contents[0];
  const fileResource = (await post("resources/read", { uri: `sedum-note://attachment/${smallFile.attachmentId}` }, { token })).message.result.contents[0];
  expect(noteResource.text.startsWith("# MCP から作ったメモ") && Buffer.from(fileResource.blob, "base64").toString() === "a,b", "resources/read returns the note and the attachment");

  // 4. 有効のまま設定を変える。
  await app.click(await app.waitForXPath("//summary[contains(., '詳しい設定')]", 10_000));
  await chooseOption("select[id$='-permanentDelete']", "allow");
  const listedTools = async (tokenToUse) => (await post("tools/list", {}, { token: tokenToUse })).message.result.tools;
  await expectSoon(async () => (await listedTools(token)).some((tool) => tool.name === "delete_note_permanently"), "after allowing permanent deletion, that tool is listed");
  await clickButton("トークンを再生成");
  await clickButton("トークンを再生成", DIALOG);
  const isAccepted = async (tokenToUse) => (await post("server/discover", {}, { token: tokenToUse })).status === 200;
  await expectSoon(async () => (await post("server/discover", {}, { token })).status === 401, "after renewing the token, the old token is refused");
  const [renewedToken] = await shownTokens();
  expect(await isAccepted(renewedToken), "and the new token is accepted");
  token = renewedToken;
  const portField = await app.waitForXPath("//input[@id='mcp-port']", 10_000);
  await app.command("POST", `/element/${portField}/clear`, {});
  await app.type(portField, String(CHANGED_PORT));
  await app.click(await app.waitForXPath("//input[@id='mcp-port']/following-sibling::button", 10_000));
  port = CHANGED_PORT;
  await expectSoon(async () => (await isAccepted(token)) && (await connectionTo(DEFAULT_PORT)) === "ECONNREFUSED", "after changing the port, only the new port is open");
  writeFileSync(`${outputDirectory}/mcp-settings-port.png`, await app.screenshotPng());

  // 5. 毎回確認。
  const editPermission = "select[id^='mcp-permission'][id$='-edit']";
  await chooseOption(editPermission, "ask");
  await expectSoon(() => execute(`return document.querySelector(${JSON.stringify(editPermission)}).value === "ask"`), "edits can be set to ask every time");
  const approvedCall = callTool("append_to_note", { noteId: created.noteId, markdown: "許可した行" });
  await app.waitForXPath("//*[contains(@class, 'mcp-approvals')]", 15_000);
  writeFileSync(`${outputDirectory}/mcp-approval.png`, await app.screenshotPng());
  await clickButton("許可");
  await approvedCall;
  const rejectedCall = callTool("append_to_note", { noteId: created.noteId, markdown: "拒否した行" }).then(() => "done", (error) => String(error));
  await clickButton("拒否");
  const rejection = await rejectedCall;
  const afterApprovals = (await callTool("get_note", { noteId: created.noteId })).markdown;
  expect(rejection.includes("did not approve") && afterApprovals.includes("許可した行") && !afterApprovals.includes("拒否した行"), "a call that asks runs only when it is allowed in the app window");
  await chooseOption(editPermission, "allow");

  // 6. もう 1 つのクライアント。
  await clickButton("クライアントを追加");
  await app.type(await app.waitForXPath(`${DIALOG}//input`, 10_000), "調べもの用");
  await clickButton("追加", DIALOG);
  await app.waitForXPath("//details[contains(@class, 'mcp-client')][2]", 30_000);
  await clickButton("トークンを表示", lastClientXPath);
  await app.click(await app.waitForXPath(`${lastClientXPath}//input[starts-with(@id, 'mcp-read-only')]`, 10_000));
  const readOnlyToken = (await shownTokens()).at(-1);
  await expectSoon(async () => {
    const readOnlyTools = await listedTools(readOnlyToken);
    return readOnlyToken !== token && readOnlyTools.length > 0 && readOnlyTools.every((tool) => tool.annotations.readOnlyHint);
  }, "the second client has its own token and only reading tools");
  writeFileSync(`${outputDirectory}/mcp-second-client.png`, await app.screenshotPng());
  await clickButton("クライアントを削除", lastClientXPath);
  await clickButton("削除", DIALOG);
  await expectSoon(async () => (await post("server/discover", {}, { token: readOnlyToken })).status === 401 && (await isAccepted(token)), "after deleting it, only its token is refused");
  await app.click(await app.waitForXPath("//summary[contains(., 'AIクライアントの操作の記録')]", 10_000));
  const callLog = await execute(`return document.querySelector(".mcp-call-log").innerText`);
  expect(callLog.includes("MCP から作ったメモ") && callLog.includes("許可されなかったため"), "the settings screen lists what the clients did");
  writeFileSync(`${outputDirectory}/mcp-call-log.png`, await app.screenshotPng());

  // 7. 窓を最小化した状態。
  await app.command("POST", "/window/minimize", {});
  await pause(5_000);
  const startedAt = Date.now();
  const whileMinimized = await callTool("search_notes", {});
  expect(whileMinimized.totalCount === 1, `a request is answered after asking to minimize the window (${Date.now() - startedAt} ms)`);
  await app.command("POST", "/window/maximize", {});

  // 8. ロック中の応答。
  await app.click(await app.waitForXPath("//nav[@aria-label='設定のページ']//button[normalize-space(.)='セキュリティ']", 30_000));
  await clickButton("今すぐロック");
  const answersLocked = async () => {
    const { isError, content } = (await post("tools/call", { name: "search_notes", arguments: {} }, { token })).message.result;
    const refusedToStart = await post("server/discover", {}, { token });
    return isError && content[0].text.includes("is locked") && refusedToStart.message.error.message.includes("is locked");
  };
  await expectSoon(answersLocked, "after locking the app, calls are answered with the reason");
  writeFileSync(`${outputDirectory}/mcp-locked.png`, await app.screenshotPng());
  await app.reloadInJapanese();
  const passphraseField = await app.waitForXPath("//input[@id='unlock-passphrase']", 30_000);
  await expectSoon(answersLocked, "after reopening the app, it still answers that the app is locked");
  await app.type(passphraseField, PASSPHRASE);
  await clickButton("解除");
  await app.waitForXPath("//button[@aria-label='設定']", 60_000);
  await expectSoon(async () => (await callTool("search_notes", {})).totalCount === 1 && (await post("server/discover", {}, {})).status === 401, "after unlocking, the same token works again and a request without a token is refused");
} finally {
  await app.end().catch(() => undefined);
}
