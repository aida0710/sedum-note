// MCP のサーバーが出すもの（ツール、リソース、プロンプト）の型。版によらない。

export type JsonObject = Record<string, unknown>;

export type McpTool = {
  name: string;
  title: string;
  description: string;
  // 引数の JSON Schema（type は object）。
  inputSchema: JsonObject;
  // 結果の JSON Schema。画像を返すことのあるツールは持たない（結果の形が 1 つに決まらない）。
  outputSchema?: JsonObject;
  // 読むだけのツールは true。クライアントが確認の出し方を決めるのに使う。
  readOnly: boolean;
  // 元に戻せない変更をするツールは true。
  destructive: boolean;
  // 結果は JSON のオブジェクトか、画像（McpToolMedia）。失敗は McpToolError を投げる。
  run: (toolArguments: JsonObject) => Promise<unknown>;
};

export type McpResource = { uri: string; name: string; title?: string; mimeType?: string; size?: number; annotations?: { lastModified?: string } };
export type McpResourceTemplate = { uriTemplate: string; name: string; title?: string; description?: string; mimeType?: string };
export type McpResourceContents = { uri: string; mimeType?: string } & ({ text: string } | { blob: string });

export type McpResourceProvider = {
  templates: McpResourceTemplate[];
  // cursor は、前のページで返した nextCursor。読めない cursor なら null を返す。
  list: (cursor: string | undefined) => Promise<{ resources: McpResource[]; nextCursor?: string } | null>;
  // その uri のものが無ければ null。
  read: (uri: string) => Promise<McpResourceContents | null>;
};

export type McpPrompt = {
  name: string;
  title: string;
  description: string;
  arguments: Array<{ name: string; title: string; description: string; required: boolean }>;
  // AI に渡す、利用者の発言の文。
  text: (promptArguments: Record<string, string>) => string;
};

// 呼び出し側に伝える失敗（引数が違う、対象が無い、など）。
export class McpToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpToolError";
  }
}

// 画像を見せる結果。description は、画像と一緒に返す説明（JSON にできる値）。
export class McpToolMedia {
  constructor(readonly description: unknown, readonly image: { mimeType: string; base64: string }) {}
}

export type McpServerDefinition = {
  name: string;
  version: string;
  // クライアント（AI）に渡す、このサーバーの使い方。
  instructions: string;
  tools: McpTool[];
  resources: McpResourceProvider;
  prompts: McpPrompt[];
  // ツールの呼び出しを、いつ・どう動かすか（順番待ち、やり直しの扱い）。
  runTool: RunMcpTool;
};

// notes は、結果とは別に、AI に読ませる一言。
type McpToolOutcome = { result: unknown; notes?: string[] };
export type RunMcpTool = (tool: McpTool, toolArguments: JsonObject) => Promise<McpToolOutcome>;
