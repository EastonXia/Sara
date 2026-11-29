/**
 * Agent 声明：纯声明，无执行逻辑。执行由 runtime 的 Orchestrator 完成。
 * prompt 与 promptFile 二选一；promptFile 相对于 agent 声明文件所在目录。
 */
export interface AgentDefinition {
  name: string;
  skills: string[];
  tools: string[];
  prompt?: string;
  promptFile?: string;
  model?: string;
}

/** 扫描后的 Agent：promptFile 已读入，prompt 必有值（无则为空串） */
export interface ResolvedAgent extends AgentDefinition {
  prompt: string;
}
