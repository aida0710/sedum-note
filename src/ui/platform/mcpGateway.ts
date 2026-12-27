// アプリの Rust 側の MCP の窓口（src-tauri/src/mcp_gateway.rs）を、画面から始める・止める。
// 窓口があるのは PC 版（デスクトップのアプリ）だけで、このファイルを使うコードも PC 版にだけ同梱する。

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { McpHttpRequest, McpHttpResponse } from "../../core/mcp/jsonRpc";

// mcp_gateway.rs の REQUEST_EVENT と揃える。
const REQUEST_EVENT = "mcp-request";
// 窓口が画面の応答を待つ時間。mcp_gateway.rs の RESPONSE_TIMEOUT と揃える。過ぎた要求には、窓口がもう失敗を返している。
export const RESPONSE_TIMEOUT_MILLISECONDS = 300_000;

export const mcpEndpointUrl = (port: number): string => `http://127.0.0.1:${port}/mcp`;

// 受け付けるクライアント。トークンが合った要求に、clientId を付けて渡してくる。
export type AcceptedMcpClient = { id: string; token: string };
// receivedAt は、窓口に届いた時刻（1970 年からのミリ秒）。clientId は、ロック中に届いた要求なら null。
type ForwardedMcpRequest<ClientId> = McpHttpRequest & { clientId: ClientId; receivedAt: number };
export type McpGatewayRequest = ForwardedMcpRequest<string>;

type ForwardedRequest = { requestId: number; clientId: string | null; receivedAt: number; headers: Record<string, string> };

export type StopMcpGateway = () => Promise<void>;

type McpGatewayOptions = {
  port: number;
  clients: AcceptedMcpClient[];
  handle: (request: McpGatewayRequest) => Promise<McpHttpResponse>;
};

type LockedMcpGatewayOptions = { port: number; handle: (request: McpHttpRequest) => Promise<McpHttpResponse> };

export const startMcpGateway = ({ port, clients, handle }: McpGatewayOptions): Promise<StopMcpGateway> =>
  // clients を渡して開いた窓口は、どの要求にも clientId を付ける。
  openGateway({ port, clients, handle: (request) => handle(request as McpGatewayRequest) });

// ロック中の窓口。だれからの要求かを確かめずに渡してくるので、handle はロック中であることだけを答える。
export const startLockedMcpGateway = ({ port, handle }: LockedMcpGatewayOptions): Promise<StopMcpGateway> => openGateway({ port, clients: null, handle });

type OpenGatewayOptions = { port: number; clients: AcceptedMcpClient[] | null; handle: (request: ForwardedMcpRequest<string | null>) => Promise<McpHttpResponse> };

// 前の画面が開いた窓口を止め終えたか（stopMcpGateway）。止める前に開くと、開いたばかりの窓口を止めてしまう。
let previousGatewayStopped: Promise<void> = Promise.resolve();

// 窓口を開き、届いた要求を handle に渡して応答を返す。返り値を呼ぶと止まる。
// ポートがほかのプログラムに使われているときなどは、理由を投げる。
async function openGateway({ port, clients, handle }: OpenGatewayOptions): Promise<StopMcpGateway> {
  await previousGatewayStopped;
  const answer = async ({ requestId, ...request }: ForwardedRequest): Promise<McpHttpResponse> => {
    try {
      const body = new TextDecoder().decode(await invoke<ArrayBuffer>("mcp_take_request_body", { requestId }));
      return await handle({ ...request, body });
    } catch (error) {
      return { status: 500, body: JSON.stringify({ error: String(error) }) };
    }
  };
  const stopListening = await listen<ForwardedRequest>(REQUEST_EVENT, ({ payload }) => {
    void answer(payload).then((response) => invoke("mcp_respond", { requestId: payload.requestId, status: response.status, body: response.body }));
  });
  let generation: number;
  try {
    generation = await invoke<number>("mcp_start", { port, clients });
  } catch (error) {
    stopListening();
    throw new Error(String(error));
  }
  return async () => {
    stopListening();
    // 自分が開いた待ち受けだけを止める（設定を変えて開き直したあとの、新しい待ち受けを止めない）。
    await invoke("mcp_stop", { generation });
  };
}

// 開いている窓口の、受け付けるクライアントを差し替える。窓口は開いたままにする。
export async function setMcpGatewayClients(clients: AcceptedMcpClient[]): Promise<void> {
  await invoke("mcp_set_clients", { clients });
}

// 画面を読み込み直したあとに、前の画面が開いた窓口が残っていれば止める。このあとに開く窓口は、止め終わるのを待つ。
export function stopMcpGateway(): void {
  previousGatewayStopped = invoke<void>("mcp_stop").catch(() => undefined);
}
