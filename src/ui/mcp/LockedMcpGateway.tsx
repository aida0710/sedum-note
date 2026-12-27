// ロックしている間の MCP の窓口。メモは扱えないので、どの要求にも「ロック中なので、利用者に解除を頼む」とだけ答える
// （窓口を閉じると、AI には接続できない理由が分からない）。

import { useEffect, useMemo, useState } from "react";
import { handleMcpRequestWhileLocked } from "../../core/mcp/mcpServer";
import { type McpEndpoint, readMcpEndpoint } from "../../core/vault/mcpSettings";
import { startLockedMcpGateway } from "../platform/mcpGateway";
import { createAppEnvironment } from "../session/appEnvironment";
import { MCP_SERVER_IDENTITY } from "./mcpServerIdentity";
import { useOpenMcpGateway } from "./useOpenMcpGateway";

export default function LockedMcpGateway({ spaceId }: { spaceId: string }) {
  const { localStore } = useMemo(() => createAppEnvironment(spaceId), [spaceId]);
  const [endpoint, setEndpoint] = useState<McpEndpoint | null>(null);
  useEffect(() => {
    let left = false;
    void readMcpEndpoint(localStore).then((stored) => {
      if (!left) {
        setEndpoint(stored);
      }
    });
    return () => {
      left = true;
    };
  }, [localStore]);
  // 開けなかった理由は、ロックの画面には出さない（解除すると、設定の画面に出る）。
  useOpenMcpGateway({
    port: endpoint?.enabled ? endpoint.port : null,
    open: (port) => startLockedMcpGateway({ port, handle: (request) => handleMcpRequestWhileLocked(request, MCP_SERVER_IDENTITY) }),
  });
  return null;
}
