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
 * LLM Provider 接口。框架内置 OpenAI 兼容实现放在 providers/，
 * demo 可实现本接口并注册进框架，框架代码不改。
 */
export interface LlmProvider {
  /** 一次性返回完整文本 */
  chat(messages: LlmMessage[], options?: LlmChatOptions): Promise<string>;
  /** 逐段产出增量文本（SSE 分片） */
  streamChat(messages: LlmMessage[], options?: LlmChatOptions): AsyncIterable<string>;
  /**
   * 一次性返回完整 assistant 消息（含 tool_calls）。可选：未实现的自定义 Provider
   * 由 LlmGateway 退化为纯文本，Planner 走 prompt-JSON 兜底。
   */
  chatMessage?(messages: LlmMessage[], options?: LlmChatOptions): Promise<LlmMessage>;
}
