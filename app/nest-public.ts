// 框架对外公开面：宿主从包的类型入口（index.d.ts / nest.d.ts）引用到的合同与可注入模块。

// 合同类型（StepType / Step / PlanAction / PlanResult / RunResult / TraceRun / Llm* / EmbeddingProvider 等）
export * from './ai/contracts';

// Agent 声明
export type { AgentDefinition } from './ai/agent/agent.interface';

// Skill 声明与运行上下文
export type { SkillContext, SkillDefinition } from './ai/skill/skill.interface';

// RAG：宿主自己开灌库端点时，靠这两个注入
export { RagModule } from './ai/rag/rag.module';
export { RetrieverService } from './ai/rag/retriever.service';
