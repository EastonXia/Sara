import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { LlmModule } from '../llm/llm.module';
import { MemoryModule } from '../memory/memory.module';
import { SkillModule } from '../skill/skill.module';
import { TraceModule } from '../trace/trace.module';
import { ToolModule } from '../tool/tool.module';
import { ExecutorService } from './executor.service';
import { OrchestratorService } from './orchestrator.service';
import { PlannerService } from './planner.service';

@Module({
  imports: [LlmModule, SkillModule, ToolModule, AgentModule, TraceModule, MemoryModule],
  providers: [PlannerService, ExecutorService, OrchestratorService],
  exports: [OrchestratorService],
})
export class RuntimeModule {}
