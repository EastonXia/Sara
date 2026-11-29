import { Injectable } from '@nestjs/common';
import type { ToolRegistryService } from '../tool/tool-registry.service';
import type { McpServerHandle } from './mcp.loader';
import type { McpClient } from './mcp.client';

/**
 * MCP 客户端注册表：把 loader 产出的 MCP 工具注册进 ToolRegistry，并持有 client 以便关闭。
 * 只注册 source 为 mcp 的工具；client 句柄是运行时连接，不是事实来源（事实来源仍是 Trace / Store）。
 */
@Injectable()
export class McpRegistryService {
  private readonly clients: McpClient[] = [];

  registerAll(toolRegistry: ToolRegistryService, servers: McpServerHandle[]): void {
    for (const server of servers) {
      // 先记下 client，保证中途注册失败时 closeAll 能释放连接
      this.clients.push(server.client);
      for (const tool of server.tools) {
        if (tool.source !== 'mcp') {
          throw new Error(`[mcp] tool "${tool.name}" 的 source 必须为 mcp，实际为 ${String(tool.source)}`);
        }
        toolRegistry.register(tool);
      }
      const names = server.tools.map(tool => tool.name).join(', ') || '(none)';
      // eslint-disable-next-line no-console
      console.log(`[mcp] server "${server.name}" registered ${server.tools.length} tool(s): ${names}`);
    }
  }

  async closeAll(): Promise<void> {
    const clients = this.clients.splice(0);
    await Promise.all(
      clients.map(client =>
        client.close().catch(err => {
          const reason = err instanceof Error ? err.message : String(err);
          // eslint-disable-next-line no-console
          console.log(`[mcp] close "${client.name}" failed: ${reason}`);
        }),
      ),
    );
  }
}
