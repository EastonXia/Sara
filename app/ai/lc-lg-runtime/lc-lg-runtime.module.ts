import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { MemoryModule } from '../memory/memory.module';
import { SkillModule } from '../skill/skill.module';
import { TraceModule } from '../trace/trace.module';
import { ToolModule } from '../tool/tool.module';
import { ExecutorService } from '../runtime/executor.service';
import { LangChainPlannerService } from './langchain/langchain-planner.service';
import { LangGraphOrchestratorService } from './langgraph/langgraph-orchestrator.service';

/**
 * LangChain + LangGraph 运行时。HTTP 生产路径经 LangGraphOrchestratorService。
 * ExecutorService 只在本模块注册一份且不导出，避免与 RuntimeModule 的同名 provider 争抢 token。
 * runtime/ 下的自研 while 实现保留作对照教材，不由本模块引用。
 */
@Module({
  imports: [SkillModule, ToolModule, AgentModule, TraceModule, MemoryModule],
  providers: [LangChainPlannerService, LangGraphOrchestratorService, ExecutorService],
  exports: [LangGraphOrchestratorService],
})
export class LcLgRuntimeModule {}
