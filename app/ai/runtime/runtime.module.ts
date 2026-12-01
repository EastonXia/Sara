import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { MemoryModule } from '../memory/memory.module';
import { SkillModule } from '../skill/skill.module';
import { TraceModule } from '../trace/trace.module';
import { ToolModule } from '../tool/tool.module';
import { LangChainPlannerService } from './langchain/langchain-planner.service';
import { LangGraphOrchestratorService } from './langgraph/langgraph-orchestrator.service';

/**
 * 运行时装配（LangChain + LangGraph）。HTTP 生产路径经 LangGraphOrchestratorService。
 * ExecutorService 由 ToolModule 提供并导出，本模块不再重复注册。
 */
@Module({
  imports: [SkillModule, ToolModule, AgentModule, TraceModule, MemoryModule],
  providers: [LangChainPlannerService, LangGraphOrchestratorService],
  exports: [LangGraphOrchestratorService],
})
export class RuntimeModule {}
