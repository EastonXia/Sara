import { Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { builtinTools } from './builtin';
import type { ToolDefinition } from './tool.interface';

/**
 * Tool 注册表。只管注册、查询，不内联任何工具的声明或 execute。
 * register 对外可见：RAG retrieve、MCP 工具等经此注册。
 */
@Injectable()
export class ToolRegistryService implements OnModuleInit {
  private readonly tools = new Map<string, ToolDefinition>();

  constructor(private readonly moduleRef: ModuleRef) {}

  onModuleInit(): void {
    for (const factory of builtinTools) {
      this.register(factory({ moduleRef: this.moduleRef }));
    }

    const names = this.listNames().join(', ') || '(none)';
    // eslint-disable-next-line no-console
    console.log(`[tool] registered ${this.tools.size} tool(s): ${names}`);
  }

  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`[tool] duplicate tool name "${tool.name}"`);
    }
    this.tools.set(tool.name, tool);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  listNames(): string[] {
    return [...this.tools.keys()];
  }
}
