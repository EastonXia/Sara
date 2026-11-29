import type { ModuleRef } from '@nestjs/core';

/** Tool 来源：内置（builtin）或 MCP 外部 server */
export type ToolSource = 'builtin' | 'mcp';

/**
 * Tool 声明。内置 Skill 与 MCP 工具统一成此形态。
 * 声明与 execute 写在同一文件，不另建配置入口。
 */
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute(input: unknown): Promise<unknown>;
  source?: ToolSource;
}

/** 内置 Tool 工厂的依赖。后续按需扩展，不在此预留。 */
export interface BuiltinToolDeps {
  moduleRef: ModuleRef;
}

/** 内置 Tool 工厂：接收依赖，返回完整 ToolDefinition */
export type BuiltinToolFactory = (deps: BuiltinToolDeps) => ToolDefinition;
