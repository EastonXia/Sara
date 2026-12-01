import { Module } from '@nestjs/common';
import { RagModule } from '../rag/rag.module';
import { SkillModule } from '../skill/skill.module';
import { ExecutorService } from './executor.service';
import { ToolRegistryService } from './tool-registry.service';

/**
 * Tool 装配。内置 retrieve 经 builtin/index.ts 注册（由 ToolRegistryService.onModuleInit 统一执行）。
 * ExecutorService 随本模块导出，供 runtime 的编排器使用。
 */
@Module({
  imports: [RagModule, SkillModule],
  providers: [ToolRegistryService, ExecutorService],
  exports: [ToolRegistryService, ExecutorService],
})
export class ToolModule {}
