// 対応する MCP の版。

export const MCP_PROTOCOL_VERSION = "2026-07-28";
// initialize で始める、以前の版（新しい順）。どれも Streamable HTTP の版で、それより前の HTTP+SSE の版（2024-11-05）には対応しない。
export const LEGACY_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
export const SUPPORTED_PROTOCOL_VERSIONS = [MCP_PROTOCOL_VERSION, ...LEGACY_PROTOCOL_VERSIONS];

// 要求の params._meta の中の、版の項目。
export const PROTOCOL_VERSION_META = "io.modelcontextprotocol/protocolVersion";
