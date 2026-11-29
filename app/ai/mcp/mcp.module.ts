import { Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ToolModule } from '../tool/tool.module';
import { ToolRegistryService } from '../tool/tool-registry.service';
import { McpLoader } from './mcp.loader';
import { McpRegistryService } from './mcp-registry.service';

/**
 * MCP 装配。imports ToolModule：保证 ToolRegistry 的 builtin 注册先于本模块 onModuleInit 完成。
 * onModuleInit：loader.load → registry.registerAll；onModuleDestroy：关闭所有 client（stdio 结束子进程，HTTP 只断开）。
 */
@Module({
  imports: [ToolModule],
  providers: [McpLoader, McpRegistryService],
  exports: [McpLoader, McpRegistryService],
})
export class McpModule implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly loader: McpLoader,
    private readonly registry: McpRegistryService,
    private readonly tools: ToolRegistryService,
  ) {}

  async onModuleInit(): Promise<void> {
    const servers = await this.loader.load();
    this.registry.registerAll(this.tools, servers);
  }

  async onModuleDestroy(): Promise<void> {
    await this.registry.closeAll();
  }
}
