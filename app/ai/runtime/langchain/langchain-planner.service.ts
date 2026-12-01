import { Injectable } from '@nestjs/common';
import { AIMessage, type BaseMessage, HumanMessage, SystemMessage, ToolMessage } from '@langchain/core/messages';
import type { StructuredTool } from '@langchain/core/tools';
import { randomUUID } from 'crypto';
import { ConfigService } from '../../../config/config.service';
import type { LlmChatOptions, LlmMessage, LlmProvider, LlmToolCall, LlmToolDeclaration } from '../../contracts';
import { resolveLlm } from '../internal/load-llm-config';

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
 * 规划器：一次模型调用决定本轮动作。
 * - langchain：bindTools + invoke，结果经 LangChain 解析
 * - custom：demo 自写 LlmProvider，经 chatMessage 取回 tool_calls；未实现 chatMessage 时只能拿到纯文本，按 final 处理
 * 只做「决定」，不执行工具；执行由 LangGraph 的 execute 节点经 ExecutorService 完成。
 */
@Injectable()
export class LangChainPlannerService {
  constructor(private readonly config: ConfigService) {}

  async plan(messages: BaseMessage[], options: { tools: StructuredTool[]; model?: string }): Promise<PlanDecision> {
    const resolved = resolveLlm(this.config);
    if (resolved.kind === 'custom') {
      return this.planWithProvider(resolved.provider, messages, options);
    }

    const runnable = options.tools.length > 0 ? resolved.model.bindTools(options.tools) : resolved.model;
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
   * custom 分支：把工具 JSON schema 作为 tools 传给 Provider，从返回的 LlmMessage 解析 tool_calls。
   * 没有 tool_calls 即为 final。
   */
  private async planWithProvider(
    provider: LlmProvider,
    messages: BaseMessage[],
    options: { tools: StructuredTool[]; model?: string },
  ): Promise<PlanDecision> {
    const chatOptions: LlmChatOptions = {
      model: options.model,
      tools: options.tools.length > 0 ? options.tools.map(toToolDeclaration) : undefined,
    };
    const llmMessages = fromBaseMessages(messages);
    const reply: LlmMessage = provider.chatMessage
      ? await provider.chatMessage(llmMessages, chatOptions)
      : { role: 'assistant', content: await provider.chat(llmMessages, chatOptions) };

    const call: LlmToolCall | undefined = reply.tool_calls?.[0];
    if (call) {
      const parsed = parseArguments(call.function.arguments);
      return this.toToolCalls(new AIMessage(reply.content ?? ''), {
        id: call.id || randomUUID(),
        name: call.function.name,
        args: parsed.value ?? {},
        error: parsed.error,
      });
    }

    const content = reply.content ?? '';
    return { kind: 'finalAnswer', content, response: new AIMessage(content) };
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
}

/** StructuredTool → OpenAI tools 元素。SkillToolAdapter 的 schema 即原始 JSON Schema，原样透传 */
function toToolDeclaration(tool: StructuredTool): LlmToolDeclaration {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.schema as Record<string, unknown>,
    },
  };
}

function parseArguments(raw: string): { value?: unknown; error?: string } {
  try {
    return { value: raw.trim() === '' ? {} : JSON.parse(raw) };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { error: `arguments 不是合法 JSON：${reason}` };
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

/** toBaseMessages 的逆向：custom 分支需要以 OpenAI 形态发给 Provider（保留 tool_calls 与 tool_call_id） */
function fromBaseMessages(messages: BaseMessage[]): LlmMessage[] {
  return messages.map((m): LlmMessage => {
    const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
    if (m instanceof ToolMessage) {
      return { role: 'tool', tool_call_id: m.tool_call_id, content };
    }
    if (m instanceof AIMessage) {
      const toolCalls: LlmToolCall[] = (m.tool_calls ?? []).map(c => ({
        id: c.id ?? '',
        type: 'function',
        function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
      }));
      return toolCalls.length > 0 ? { role: 'assistant', content, tool_calls: toolCalls } : { role: 'assistant', content };
    }
    if (m instanceof SystemMessage) {
      return { role: 'system', content };
    }
    return { role: 'user', content };
  });
}
