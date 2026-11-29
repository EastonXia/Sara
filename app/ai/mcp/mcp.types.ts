/**
 * MCP server 声明（来自 demo 的 ai.mcp.servers）。
 * 每个 server 必须且只能配置 command（stdio 本地拉起）或 url（远程已运行的 MCP 服务）之一，校验在 load-mcp-config 中完成。
 */
export interface McpServerConfig {
  name: string;
  timeoutMs?: number;
  // stdio 本地拉起（与 url 二选一）
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  // 远程已有服务（与 command 二选一）
  url?: string;
  headers?: Record<string, string>;
}

/** ai.mcp 配置段 */
export interface McpConfig {
  enabled?: boolean;
  servers: McpServerConfig[];
}

/** tools/list 返回的单项 */
export interface McpToolDescriptor {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}
