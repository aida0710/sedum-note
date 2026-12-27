// 画面にいる間、MCP の窓口を開いておく。返り値は、開けなかった理由（ポートが使われている、など。開けていれば null）。

import { useEffect, useRef, useState } from "react";
import { describeErrorReason } from "../i18n/describeError";
import type { StopMcpGateway } from "../platform/mcpGateway";

type OpenMcpGatewayInput = {
  // 窓口を開くポート。null の間は開かない。
  port: number | null;
  open: (port: number) => Promise<StopMcpGateway>;
};

export function useOpenMcpGateway({ port, open }: OpenMcpGatewayInput): string | null {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const latestOpen = useRef(open);
  latestOpen.current = open;
  useEffect(() => {
    if (port === null) {
      return;
    }
    let stop: StopMcpGateway | null = null;
    let cancelled = false;
    setErrorMessage(null);
    latestOpen.current(port).then(
      (started) => {
        if (cancelled) {
          void started();
        } else {
          stop = started;
        }
      },
      (error: unknown) => setErrorMessage(describeErrorReason(error)),
    );
    return () => {
      cancelled = true;
      void stop?.();
    };
  }, [port]);
  return errorMessage;
}
