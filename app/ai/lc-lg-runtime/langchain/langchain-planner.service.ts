import { Injectable } from '@nestjs/common';
import { AIMessage, type BaseMessage, HumanMessage, SystemMessage, ToolMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import type { StructuredTool } from '@langchain/core/tools';
import { randomUUID } from 'crypto';
import { ConfigService } from '../../../config/config.service';
import type { LlmMessage } from '../../llm/llm.interface';

/** 占位 apiKey：demo 的 config.default.js 默认值，未覆盖时视为未配置 */
const PLACEHOLDER_API_KEY = 'xxxx';

/** ai.llm 中与 LangChain 规划器相关的字段（只取 openai-compatible 所需部分） */
interface AiLlmRoot {
  llm?: {
    default: string;
    models?: Record<string, { provider?: string; use?: string; baseURL?: string; model?: string; apiKey?: string }>;
  };
}

/** 规划器解析出的单个工具调用。error 非空表示模型给出的参数不是合法 JSON，交由 execute 节点回填 */
export interface PlannedToolCall {
  id: string;
  name: string;
  args: unknown;
  error?: string;
}

/** plan() 的产出：模型要调工具（toolCalls 仅含首个，与 T5 一致）或直接给出最终回答 */
export type PlanDecision =
  | { kind: 'toolCalls'; toolCalls: PlannedToolCall[]; response: AIMessage }
  | { kind: 'finalAnswer'; content: string; response: AIMessage };

/**
 * LangChain 规划器：bindTools 后一次调用决定本轮动作。
 * 只做「决定」，不执行工具；执行由 LangGraph 的 execute 节点经 ExecutorService 完成。
 */
@Injectable()
export class LangChainPlannerService {
  constructor(private readonly config: ConfigService) {}

  async plan(messages: BaseMessage[], options: { tools: StructuredTool[]; model?: string }): Promise<PlanDecision> {
    const model = this.createModel(options.model);
    const runnable = options.tools.length > 0 ? model.bindTools(options.tools) : model;
    const ai = (await runnable.invoke(messages)) as AIMessage;

    const call = ai.tool_calls?.[0];
    if (call) {
      return this.toToolCalls(ai, { id: call.id ?? randomUUID(), name: call.name, args: call.args });
    }

    const invalid = ai.invalid_tool_calls?.[0];
    if (invalid) {
      return this.toToolCalls(ai, {
        id: invalid.id ?? randomUUID(),
        name: invalid.name ?? '',
        args: {},
        error: `arguments 不是合法 JSON：${invalid.error ?? '未知错误'}`,
      });
    }

    return { kind: 'finalAnswer', content: ai.text, response: ai };
  }

  /**
   * 推入 messages 的 assistant 消息只保留首个 tool_call：OpenAI 要求每个 tool_call_id 都有对应 tool 消息，
   * 多余的调用若不回填会导致下一轮请求被上游拒绝。
   */
  private toToolCalls(ai: AIMessage, picked: PlannedToolCall): PlanDecision {
    const response = new AIMessage({
      content: ai.content,
      tool_calls: [{ id: picked.id, name: picked.name, args: (picked.args ?? {}) as Record<string, unknown> }],
    });
    return { kind: 'toolCalls', toolCalls: [picked], response };
  }

  /** 读取 ai.llm.default 对应的 openai-compatible 配置并创建 ChatOpenAI；model 覆盖与 LlmGateway 语义一致 */
  private createModel(modelOverride?: string): ChatOpenAI {
    const llm = this.config.get<AiLlmRoot>('ai')?.llm;
    if (!llm) {
      throw new Error('ai.llm 未配置：请在 demo 的 config.default.js 中声明 ai.llm');
    }
    const cfg = llm.models?.[llm.default];
    if (!cfg) {
      throw new Error(`ai.llm.models.${llm.default} 未配置`);
    }
    if (cfg.use) {
      throw new Error(`ai.llm.models.${llm.default}.use 自定义 Provider 不走 LangChain 规划器，请改用内置 openai-compatible`);
    }
    if (!cfg.apiKey || cfg.apiKey === PLACEHOLDER_API_KEY) {
      throw new Error(`ai.llm.models.${llm.default}.apiKey 未配置（仍为占位值），请在 config.local.js 中覆盖为真实 key`);
    }
    if (!cfg.baseURL || !cfg.model) {
      throw new Error(`ai.llm.models.${llm.default} 缺少 baseURL 或 model`);
    }
    return new ChatOpenAI({
      model: modelOverride ?? cfg.model,
      apiKey: cfg.apiKey,
      configuration: { baseURL: cfg.baseURL },
    });
  }
}

/** 把框架的 LlmMessage 序列转成 LangChain 消息（仅 system / user / assistant / tool 四种角色） */
export function toBaseMessages(messages: LlmMessage[]): BaseMessage[] {
  return messages.map(m => {
    const content = m.content ?? '';
    switch (m.role) {
      case 'system':
        return new SystemMessage(content);
      case 'user':
        return new HumanMessage(content);
      case 'assistant':
        return new AIMessage(content);
      case 'tool':
        return new ToolMessage({ tool_call_id: m.tool_call_id ?? '', content });
    }
  });
}
