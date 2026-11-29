import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import type { ToolDefinition } from '../tool/tool.interface';
import { loadMcpConfig } from './internal/load-mcp-config';
import { McpClient } from './mcp.client';
import type { McpToolDescriptor } from './mcp.types';

/** 单个已连接 server 及其适配后的 Tool 列表 */
export interface McpServerHandle {
  name: string;
  client: McpClient;
  tools: ToolDefinition[];
}

/**
 * 读取 demo 声明的 ai.mcp，逐个 server：new McpClient → connect → listTools，
 * 并把每个 MCP 工具适配为 ToolDefinition（source: 'mcp'）。
 * 任一 server 连接或列工具失败：关闭已连上的 client 并直接抛错（与 skill / agent 扫描一致，启动失败）。
 */
@Injectable()
export class McpLoader {
  constructor(private readonly config: ConfigService) {}

  async load(): Promise<McpServerHandle[]> {
    const { enabled, servers } = loadMcpConfig(this.config);
    if (!enabled || servers.length === 0) {
      return [];
    }

    const handles: McpServerHandle[] = [];
    for (const server of servers) {
      const client = new McpClient(server);
      try {
        await client.connect();
        const descriptors = await client.listTools();
        handles.push({
          name: server.name,
          client,
          tools: descriptors.map(descriptor => this.adapt(client, descriptor)),
        });
      } catch (err) {
        await client.close();
        await Promise.all(handles.map(handle => handle.client.close()));
        throw err;
      }
    }
    return handles;
  }

  private adapt(client: McpClient, descriptor: McpToolDescriptor): ToolDefinition {
    if (typeof descriptor.name !== 'string' || descriptor.name.length === 0) {
      throw new Error(`[mcp:${client.name}] tools/list 返回了缺少 name 的工具`);
    }
    return {
      name: descriptor.name,
      description: descriptor.description ?? '',
      inputSchema: descriptor.inputSchema ?? { type: 'object', properties: {} },
      source: 'mcp',
      execute: (input: unknown) => client.callTool(descriptor.name, input),
    };
  }
}
