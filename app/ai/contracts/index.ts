import type { ToolSource } from '../tool/tool.interface';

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

/** 模型返回的一次 function call（OpenAI 兼容形态）。 */
export interface LlmToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    /** 原始 JSON 字符串，由调用方解析 */
    arguments: string;
  };
}

/** 单条对话消息（OpenAI 兼容形态的最小子集）。assistant 带 tool_calls 时 content 可为 null。 */
export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: LlmToolCall[];
  /** role=tool 时必填，与对应 assistant.tool_calls[].id 配对 */
  tool_call_id?: string;
}

/** OpenAI function calling 的 tools 数组元素。 */
export interface LlmToolDeclaration {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** 单次调用选项。model 为空时使用 provider 配置里的默认 model。 */
export interface LlmChatOptions {
  model?: string;
  tools?: LlmToolDeclaration[];
  stream?: boolean;
}

/**
 * LLM Provider 接口。demo 可实现本接口并通过 ai.llm.models.<name>.use 注册，框架代码不改。
 */
export interface LlmProvider {
  /** 一次性返回完整文本 */
  chat(messages: LlmMessage[], options?: LlmChatOptions): Promise<string>;
  /** 逐段产出增量文本（SSE 分片） */
  streamChat(messages: LlmMessage[], options?: LlmChatOptions): AsyncIterable<string>;
  /**
   * 一次性返回完整 assistant 消息（含 tool_calls）。可选：未实现时 agent 路径退化为纯文本，
   * 不产生 tool_calls。
   */
  chatMessage?(messages: LlmMessage[], options?: LlmChatOptions): Promise<LlmMessage>;
}

/**
 * Embedding Provider 接口。demo 可实现本接口并通过 ai.embedding.models.<name>.use 注册，框架代码不改。
 */
export interface EmbeddingProvider {
  /** 批量向量化，返回与 texts 等长、同序的向量 */
  embed(texts: string[]): Promise<number[][]>;
}
