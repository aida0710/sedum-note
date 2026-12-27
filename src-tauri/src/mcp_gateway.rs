// MCP（Model Context Protocol）のクライアントからの要求を受ける、このマシンの中だけの窓口。
//
// ここは薄い中継だけを行う。127.0.0.1 で待ち受け、トークンを確かめ、要求を画面（WebView）へ渡して、
// 画面が返した応答をそのまま返す。メモを読む・書く処理は、ロックを解除した画面の側にしか無い
// （src/ui/mcp/）。ロック中は、画面がロック中用に開き直し、どの要求にも「ロック中」とだけ答える。
//
// 開くのはデスクトップのアプリだけ。利用者が設定で有効にしたときに、画面が mcp_start を呼ぶ。

use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tiny_http::{Method, Request, Server, StatusCode};

// 画面へ要求を渡すイベントの名前。src/ui/platform/mcpGateway.ts と揃える。
const REQUEST_EVENT: &str = "mcp-request";
// 要求を受ける道。
const ENDPOINT_PATH: &str = "/mcp";
// 要求の本文の上限。base64 にした 45 MB ほどの添付が収まる大きさ。
const MAX_REQUEST_BYTES: u64 = 64 * 1024 * 1024;
// 同時に受ける要求の数の上限。要求ごとにスレッドと本文のメモリを使うので、増え続けないようにする。
const MAX_CONCURRENT_REQUESTS: usize = 32;
// 画面が応答を返すのを待つ時間。src/ui/platform/mcpGateway.ts の RESPONSE_TIMEOUT_MILLISECONDS と揃える
// （画面は、これを過ぎた要求を始めない）。窓を最小化していると画面の処理が遅くなるので、長めに取る。
const RESPONSE_TIMEOUT: Duration = Duration::from_secs(300);
// 止める合図を見に行く間隔。
const STOP_POLL_INTERVAL: Duration = Duration::from_millis(200);
// 画面へ渡す要求のヘッダー（MCP が決めているもの）。ほかのヘッダーは渡さない。
const FORWARDED_HEADERS: [&str; 4] = ["accept", "mcp-protocol-version", "mcp-method", "mcp-name"];

// 画面から呼ぶコマンドは、どれもアプリの主スレッドの外で動かす（command(async)）。止めるときに待ち受けの
// スレッドの終わりを待つので、主スレッドで待つと、そのスレッドの後始末と互いに待ち合って止まる。

struct GatewayResponse {
  status: u16,
  // 空なら本文なし。
  body: String,
}

struct PendingRequest {
  // 画面がまだ取りに来ていない、要求の本文。
  body: Vec<u8>,
  respond: Sender<GatewayResponse>,
}

// 画面の応答を待っている要求。止めたあと（closed）は、新しく待たせない。
#[derive(Default)]
struct PendingRequests {
  closed: bool,
  by_id: HashMap<u64, PendingRequest>,
}

// 受け付けるクライアント。トークンが合った要求に、そのクライアントの ID を付けて画面へ渡す。
#[derive(Deserialize)]
pub struct AcceptedClient {
  id: String,
  token: String,
}

// None なら、ロック中。トークンは暗号化してあって照らせないので、だれの要求かを確かめずに画面へ渡す。
type AcceptedClients = Arc<Mutex<Option<Vec<AcceptedClient>>>>;

struct RunningGateway {
  // 開くたびに変わる番号。画面は、自分が開いたものだけを止める。
  generation: u64,
  stop: Sender<()>,
  // 待ち受けを開き直さずに差し替えられる（mcp_set_clients）。
  clients: AcceptedClients,
  pending: Arc<Mutex<PendingRequests>>,
  // 待ち受けのスレッド。終わるのを待ってから、次の待ち受けを同じポートに開く。
  thread: thread::JoinHandle<()>,
}

#[derive(Default)]
pub struct McpGatewayState {
  running: Mutex<Option<RunningGateway>>,
  last_generation: AtomicU64,
  // 要求の番号。前の待ち受けの要求への応答が、開き直したあとの別の要求に届かないよう、開き直しても続きから数える。
  last_request_id: Arc<AtomicU64>,
}

// 要求ごとのスレッドが使うもの。
#[derive(Clone)]
struct RequestContext {
  app: AppHandle,
  clients: AcceptedClients,
  pending: Arc<Mutex<PendingRequests>>,
  last_request_id: Arc<AtomicU64>,
  port: u16,
}

// 本文は別に渡す（mcp_take_request_body）。イベントは JavaScript の文にして渡されるので、大きな本文を載せると重い。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ForwardedRequest {
  request_id: u64,
  // ロック中は、だれの要求か分からないので無い。
  client_id: Option<String>,
  // 届いた時刻（1970 年からのミリ秒）。
  received_at: u64,
  headers: HashMap<String, String>,
}

// 待ち受けを始め、その番号を返す。既に動いていれば、止めて終わるのを待ってから始め直す（ポートを変えたとき、ロックしたとき・
// 解除したとき）。ロック中は clients を渡さない。
#[tauri::command(async)]
pub fn mcp_start(app: AppHandle, state: State<'_, McpGatewayState>, port: u16, clients: Option<Vec<AcceptedClient>>) -> Result<u64, String> {
  // 止め終えて開き終えるまで持つ（止めている途中のポートを、次の待ち受けが開こうとしないように）。
  let mut running = state.running.lock().unwrap();
  if let Some(gateway) = running.take() {
    close(gateway);
  }
  let server = Server::http(("127.0.0.1", port)).map_err(|error| error.to_string())?;
  let (stop, stopped) = mpsc::channel::<()>();
  let clients = Arc::new(Mutex::new(clients));
  let pending = Arc::new(Mutex::new(PendingRequests::default()));
  let context = RequestContext { app, clients: clients.clone(), pending: pending.clone(), last_request_id: state.last_request_id.clone(), port };
  let generation = state.last_generation.fetch_add(1, Ordering::Relaxed) + 1;
  let thread = thread::spawn(move || {
    let active_requests = Arc::new(AtomicUsize::new(0));
    // 遅い要求がほかの要求を待たせないよう、要求ごとにスレッドを立てる。書く要求の順番は、画面の側で守る。
    while stopped.try_recv().is_err() {
      match server.recv_timeout(STOP_POLL_INTERVAL) {
        Ok(Some(request)) => serve_in_background(request, &context, &active_requests),
        Ok(None) => {}
        Err(_) => break,
      }
    }
  });
  *running = Some(RunningGateway { generation, stop, clients, pending, thread });
  Ok(generation)
}

// 動いている待ち受けの、受け付けるクライアントを差し替える。待ち受けは開いたままにする（開き直すと、
// 応答を待っている要求が取り消され、開き直すまでに届いた要求は断られる）。
#[tauri::command(async)]
pub fn mcp_set_clients(state: State<'_, McpGatewayState>, clients: Vec<AcceptedClient>) {
  if let Some(gateway) = state.running.lock().unwrap().as_ref() {
    *gateway.clients.lock().unwrap() = Some(clients);
  }
}

// 待ち受けを止める。generation を渡すと、その番号の待ち受けが動いているときだけ止める
// （あとから開いた待ち受けを、前の画面の後始末が止めてしまわないように）。渡さなければ、動いているものを止める。
#[tauri::command(async)]
pub fn mcp_stop(state: State<'_, McpGatewayState>, generation: Option<u64>) {
  let mut running = state.running.lock().unwrap();
  let is_wanted = |gateway: &mut RunningGateway| generation.is_none_or(|wanted| wanted == gateway.generation);
  if let Some(gateway) = running.take_if(is_wanted) {
    close(gateway);
  }
}

// 画面が、渡された要求の本文を取りに来る。もう待っていない要求なら失敗を返す。
#[tauri::command(async)]
pub fn mcp_take_request_body(state: State<'_, McpGatewayState>, request_id: u64) -> Result<tauri::ipc::Response, String> {
  let pending = pending_of_running(&state).ok_or("the gateway is closed")?;
  let mut pending = pending.lock().unwrap();
  let request = pending.by_id.get_mut(&request_id).ok_or("the request is no longer waiting")?;
  Ok(tauri::ipc::Response::new(std::mem::take(&mut request.body)))
}

// 画面が、渡された要求への応答を返す。
#[tauri::command(async)]
pub fn mcp_respond(state: State<'_, McpGatewayState>, request_id: u64, status: u16, body: String) {
  let waiting = pending_of_running(&state).and_then(|pending| pending.lock().unwrap().by_id.remove(&request_id));
  if let Some(waiting) = waiting {
    let _ = waiting.respond.send(GatewayResponse { status, body });
  }
}

fn pending_of_running(state: &State<'_, McpGatewayState>) -> Option<Arc<Mutex<PendingRequests>>> {
  state.running.lock().unwrap().as_ref().map(|gateway| gateway.pending.clone())
}

fn close(gateway: RunningGateway) {
  // 応答を待っている要求を外す（要求ごとのスレッドが、来ない応答を待ち続けないように）。
  let mut pending = gateway.pending.lock().unwrap();
  pending.closed = true;
  pending.by_id.clear();
  drop(pending);
  let _ = gateway.stop.send(());
  // スレッドが終わるとポートが空く。止める合図を見に行く間隔（STOP_POLL_INTERVAL）のうちに終わる。
  let _ = gateway.thread.join();
}

fn serve_in_background(request: Request, context: &RequestContext, active_requests: &Arc<AtomicUsize>) {
  if active_requests.fetch_add(1, Ordering::SeqCst) >= MAX_CONCURRENT_REQUESTS {
    active_requests.fetch_sub(1, Ordering::SeqCst);
    reply(request, refusal(503, "too many requests at the same time"));
    return;
  }
  let context = context.clone();
  let active_requests = active_requests.clone();
  thread::spawn(move || {
    serve(request, &context);
    active_requests.fetch_sub(1, Ordering::SeqCst);
  });
}

fn serve(mut request: Request, context: &RequestContext) {
  let checked = check_request(&request, context.clients.lock().unwrap().as_deref(), context.port);
  let response = match checked {
    Err(refusal) => refusal,
    Ok(client_id) => forward_to_screen(&mut request, context, client_id),
  };
  reply(request, response);
}

// 応答を書いて、接続を閉じさせる。つないだままの接続を使い回して、待ち受けを止めたあと（ロックしたとき、ポートを変えたとき）に
// 届いた要求は、断られずに待たされるため。tiny_http の Response は Connection のヘッダーを捨てるので、応答は自分で書く。
fn reply(request: Request, GatewayResponse { status, body }: GatewayResponse) {
  let reason = StatusCode(status).default_reason_phrase();
  let challenge = if status == 401 { "WWW-Authenticate: Bearer\r\n" } else { "" };
  let length = body.len();
  let response = format!("HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {length}\r\nConnection: close\r\n{challenge}\r\n{body}");
  let mut writer = request.into_writer();
  // 相手がもう接続を切っていれば書けないが、伝える相手もいない。
  let _ = writer.write_all(response.as_bytes()).and_then(|()| writer.flush());
}

fn refusal(status: u16, message: &str) -> GatewayResponse {
  GatewayResponse { status, body: format!("{{\"error\":\"{message}\"}}") }
}

fn header_value<'a>(request: &'a Request, name: &str) -> Option<&'a str> {
  request
    .headers()
    .iter()
    .find(|header| header.field.as_str().as_str().eq_ignore_ascii_case(name))
    .map(|header| header.value.as_str())
}

// このマシンの中の、受け付けている MCP のクライアントからの要求かを確かめ、そのクライアントの ID を返す（ロック中は None）。
fn check_request(request: &Request, clients: Option<&[AcceptedClient]>, port: u16) -> Result<Option<String>, GatewayResponse> {
  // ブラウザで開いたページからの要求には Origin が付く。MCP のクライアントは付けないので、付いていれば断る
  // （開いている Web ページが 127.0.0.1 を叩いて、メモを読むのを防ぐ）。
  if header_value(request, "origin").is_some() {
    return Err(refusal(403, "requests from web pages are not accepted"));
  }
  // 別の名前をこのマシンへ向ける手口（DNS リバインディング）で届いた要求を断る。
  let host = header_value(request, "host").unwrap_or("");
  if host != format!("127.0.0.1:{port}") && host != format!("localhost:{port}") {
    return Err(refusal(403, "unexpected host"));
  }
  let presented = header_value(request, "authorization").and_then(|value| value.strip_prefix("Bearer ")).unwrap_or("");
  let client_id = match clients {
    Some(clients) => Some(client_with_token(clients, presented).ok_or_else(|| refusal(401, "missing or wrong token"))?.id.clone()),
    None => None,
  };
  if request.url() != ENDPOINT_PATH {
    return Err(refusal(404, "unknown path"));
  }
  if *request.method() != Method::Post {
    return Err(refusal(405, "only POST is supported"));
  }
  Ok(client_id)
}

fn client_with_token<'a>(clients: &'a [AcceptedClient], presented: &str) -> Option<&'a AcceptedClient> {
  clients.iter().find(|client| same_token(presented, &client.token))
}

// 比べるのにかかる時間から、合っている文字数が漏れないようにする。
fn same_token(presented: &str, expected: &str) -> bool {
  let presented = presented.as_bytes();
  let expected = expected.as_bytes();
  if presented.len() != expected.len() || expected.is_empty() {
    return false;
  }
  presented.iter().zip(expected).fold(0u8, |difference, (left, right)| difference | (left ^ right)) == 0
}

fn forward_to_screen(request: &mut Request, context: &RequestContext, client_id: Option<String>) -> GatewayResponse {
  let received_at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_millis() as u64);
  let mut body = Vec::new();
  if request.as_reader().take(MAX_REQUEST_BYTES + 1).read_to_end(&mut body).is_err() {
    return refusal(400, "the request body could not be read");
  }
  if body.len() as u64 > MAX_REQUEST_BYTES {
    return refusal(413, &format!("the request is larger than {MAX_REQUEST_BYTES} bytes"));
  }
  let headers = FORWARDED_HEADERS
    .iter()
    .filter_map(|name| header_value(request, name).map(|value| (name.to_string(), value.to_string())))
    .collect();
  let request_id = context.last_request_id.fetch_add(1, Ordering::Relaxed) + 1;
  let (respond, response) = mpsc::channel();
  {
    let mut pending = context.pending.lock().unwrap();
    if pending.closed {
      return refusal(503, "the gateway is closing (the app may be locked)");
    }
    pending.by_id.insert(request_id, PendingRequest { body, respond });
  }
  if context.app.emit(REQUEST_EVENT, ForwardedRequest { request_id, client_id, received_at, headers }).is_err() {
    context.pending.lock().unwrap().by_id.remove(&request_id);
    return refusal(503, "the app window is not available");
  }
  match response.recv_timeout(RESPONSE_TIMEOUT) {
    Ok(response) => response,
    Err(RecvTimeoutError::Disconnected) => refusal(503, "the gateway closed before the app answered (the app may be locked)"),
    Err(RecvTimeoutError::Timeout) => {
      context.pending.lock().unwrap().by_id.remove(&request_id);
      refusal(504, "the app did not answer in time; make the same call again to get its result, which does not run it twice")
    }
  }
}

#[cfg(test)]
mod tests {
  use std::io::{Read, Write};
  use std::net::TcpStream;

  use tiny_http::Server;

  use super::{client_with_token, refusal, reply, AcceptedClient};

  fn client(id: &str, token: &str) -> AcceptedClient {
    AcceptedClient { id: id.to_string(), token: token.to_string() }
  }

  #[test]
  fn トークンが合うクライアントを選ぶ() {
    let clients = [client("first", "aaaa"), client("second", "bbbb")];
    assert_eq!(client_with_token(&clients, "bbbb").map(|client| client.id.as_str()), Some("second"));
    assert!(client_with_token(&clients, "cccc").is_none());
  }

  #[test]
  fn 空のトークンは_空のトークンのクライアントとも合わない() {
    assert!(client_with_token(&[client("empty", "")], "").is_none());
  }

  #[test]
  fn 応答は_接続を閉じるようクライアントに伝える() {
    let server = Server::http("127.0.0.1:0").unwrap();
    let mut connection = TcpStream::connect(server.server_addr().to_ip().unwrap()).unwrap();
    connection.write_all(b"POST /mcp HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n").unwrap();
    reply(server.recv().unwrap(), refusal(401, "missing or wrong token"));
    let expected = "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: 34\r\nConnection: close\r\nWWW-Authenticate: Bearer\r\n\r\n{\"error\":\"missing or wrong token\"}";
    let mut received = vec![0; expected.len()];
    connection.read_exact(&mut received).unwrap();
    assert_eq!(String::from_utf8(received).unwrap(), expected);
  }
}
