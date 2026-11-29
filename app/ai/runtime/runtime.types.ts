import type { LlmMessage } from '../llm/llm.interface';
import type { ToolSource } from '../tool/tool.interface';

/** Orchestrator 单次 run 的最大轮次（每轮 = plan + execute） */
export const MAX_ITERATIONS = 5;

/** step.type：guardrail 输入被护栏拦截 / plan 规划 / skill 执行 Skill / tool 执行 Tool / observe 观察回填 / final 最终回答 */
export type StepType = 'guardrail' | 'plan' | 'skill' | 'tool' | 'observe' | 'final';

/** 每轮 run 的步骤记录。字段均可选，按 type 取用。 */
export interface Step {
  type: StepType;
  round: number;
  name?: string;
  toolCallId?: string;
  /** type=tool 时：builtin | mcp，供 SSE step 事件与 Trace 区分来源 */
  source?: ToolSource;
  input?: unknown;
  output?: unknown;
  error?: string;
}

/**
 * Planner 产出的动作：调用某个 skill/tool，或直接给出最终回答。
 * call.error 非空表示模型给出的参数无法解析，交由 Executor 转成结构化错误回填。
 */
export type PlanAction = { kind: 'call'; name: string; input: unknown; error?: string } | { kind: 'final'; content: string };

export interface PlanResult {
  action: PlanAction;
  /** 推入 messages 的 assistant 消息：主路径为 LLM 原始消息；兜底路径为合成的 tool_calls 消息 */
  response: LlmMessage;
  /** action.kind=call 时必有，与 role=tool 的 tool_call_id 配对 */
  toolCallId?: string;
}

/** run 的对外结果。字段名为合同，不可改。 */
export interface RunResult {
  runId: string;
  output: string;
  steps: Step[];
  threadId: string;
}

export type RunStatus = 'running' | 'done' | 'failed';

/** 落盘到 TraceStore 的完整 run 记录，是 RunResult 的超集。 */
export interface TraceRun extends RunResult {
  agent: string;
  input: string;
  status: RunStatus;
  error?: string;
  createdAt: string;
  finishedAt?: string;
}
