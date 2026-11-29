import type { ConfigService } from '../../../config/config.service';
import type { McpConfig, McpServerConfig } from '../mcp.types';

/** 合并后的 ai.mcp 解析结果 */
export interface LoadedMcpConfig {
  enabled: boolean;
  servers: McpServerConfig[];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

/**
 * 读取合并后的 ai.mcp（ConfigService 已深合并，这里不做二次合并）。
 * - 缺省或 enabled 非 true：返回 { enabled: false, servers: [] }
 * - 保留 name + (command 或 url) 的条目；两者都没有的条目丢弃并打日志
 * - command 与 url 同时配置：直接报错，不猜
 * - server name 重复：直接报错
 */
export function loadMcpConfig(config: ConfigService): LoadedMcpConfig {
  const mcp = config.get<{ mcp?: McpConfig }>('ai')?.mcp;
  if (!mcp || mcp.enabled !== true) {
    return { enabled: false, servers: [] };
  }

  const raw: unknown[] = Array.isArray(mcp.servers) ? mcp.servers : [];
  const servers: McpServerConfig[] = [];
  const seen = new Set<string>();

  raw.forEach((item, index) => {
    const entry = item as Partial<McpServerConfig> | null | undefined;
    if (!entry || !isNonEmptyString(entry.name)) {
      // eslint-disable-next-line no-console
      console.log(`[mcp] ai.mcp.servers[${index}] 缺少 name，已忽略`);
      return;
    }

    const hasCommand = isNonEmptyString(entry.command);
    const hasUrl = isNonEmptyString(entry.url);
    if (hasCommand && hasUrl) {
      throw new Error(`[mcp] ai.mcp.servers "${entry.name}" 同时配置了 command 与 url，请二选一`);
    }
    if (!hasCommand && !hasUrl) {
      // eslint-disable-next-line no-console
      console.log(`[mcp] ai.mcp.servers "${entry.name}" 既无 command 也无 url，已忽略`);
      return;
    }
    if (entry.args !== undefined && !isStringArray(entry.args)) {
      throw new Error(`[mcp] ai.mcp.servers "${entry.name}".args 必须是字符串数组`);
    }
    if (seen.has(entry.name)) {
      throw new Error(`[mcp] ai.mcp.servers name 重复："${entry.name}"`);
    }
    seen.add(entry.name);
    servers.push(entry as McpServerConfig);
  });

  return { enabled: true, servers };
}
