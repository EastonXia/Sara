import { Module } from '@nestjs/common';
import { AgentModule } from './agent/agent.module';
import { AiController } from './ai.controller';
import { EmbeddingModule } from './embedding/embedding.module';
import { EvalRunnerService } from './eval/eval-runner.service';
import { GuardrailModule } from './guardrail/guardrail.module';
import { LcLgRuntimeModule } from './lc-lg-runtime/lc-lg-runtime.module';
import { LlmModule } from './llm/llm.module';
import { McpModule } from './mcp/mcp.module';
import { MemoryModule } from './memory/memory.module';
import { RagModule } from './rag/rag.module';
import { RuntimeModule } from './runtime/runtime.module';
import { SkillModule } from './skill/skill.module';
import { StoreModule } from './store/store.module';
import { ToolModule } from './tool/tool.module';
import { TraceModule } from './trace/trace.module';

/**
 * AI 框架装配模块。被 SaraModule 导入。
 * trace / eval 暂无独立 module 文件，直接在本模块 providers 中声明；guardrail 已有 GuardrailModule。
 */
@Module({
  imports: [
    LlmModule,
    EmbeddingModule,
    StoreModule,
    SkillModule,
    ToolModule,
    McpModule,
    AgentModule,
    RuntimeModule,
    LcLgRuntimeModule,
    TraceModule,
    RagModule,
    MemoryModule,
    GuardrailModule,
  ],
  controllers: [AiController],
  providers: [EvalRunnerService],
})
export class AiModule {}
