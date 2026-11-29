import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { LlmGateway } from '../llm/llm.gateway';
import type { LlmMessage, LlmToolCall, LlmToolDeclaration } from '../llm/llm.interface';
import type { PlanAction, PlanResult } from './runtime.types';

/** 兜底协议说明：仅在工具可用时追加，不写入 Orchestrator 的 messages */
const PROMPT_JSON_PROTOCOL =
  '若需要调用工具且无法使用原生 function calling，只输出一个 JSON 对象：{"tool":"<名称>","arguments":{...}}；' +
  '若可直接回答，只输出 {"final":"<回答>"} 或直接输出自然语言。';

interface PromptJsonAction {
  tool?: unknown;
  arguments?: unknown;
  final?: unknown;
}

interface ParsedArguments {
  value: unknown;
  error?: string;
}

function parseArguments(raw: string): ParsedArguments {
  try {
    return { value: raw.trim() === '' ? {} : JSON.parse(raw) };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { value: undefined, error: `arguments 不是合法 JSON：${reason}` };
  }
}

/** 从模型文本中取出 JSON 对象（支持 ```json 代码块包裹）；取不到返回 undefined */
function parsePromptJson(content: string | null): PromptJsonAction | undefined {
  if (!content) {
    return undefined;
  }
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : content).trim();
  try {
    const parsed: unknown = JSON.parse(candidate);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as PromptJsonAction)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 规划器：一次 LLM 调用决定本轮动作。
 * 主路径：LlmGateway 返回的 tool_calls；兜底：模型在文本里输出 prompt-JSON。
 */
@Injectable()
export class PlannerService {
  constructor(private readonly llm: LlmGateway) {}

  async plan(messages: LlmMessage[], options: { tools: LlmToolDeclaration[]; model?: string }): Promise<PlanResult> {
    const hasTools = options.tools.length > 0;
    const request = hasTools
      ? [...messages, { role: 'system' as const, content: PROMPT_JSON_PROTOCOL }]
      : messages;
    const reply = await this.llm.chatMessage(request, {
      tools: hasTools ? options.tools : undefined,
      model: options.model,
    });

    const call: LlmToolCall | undefined = reply.tool_calls?.[0];
    if (call) {
      const parsed = parseArguments(call.function.arguments);
      // 主路径：参数可解析。不可解析时先尝试 prompt-JSON 兜底，再不行才把错误交给 observe
      if (parsed.error === undefined) {
        return this.toCallResult(
          { kind: 'call', name: call.function.name, input: parsed.value },
          { ...reply, tool_calls: [call] },
          call.id,
        );
      }
      const fallback = this.fromPromptJson(reply.content);
      if (fallback) {
        return fallback;
      }
      return this.toCallResult(
        { kind: 'call', name: call.function.name, input: undefined, error: parsed.error },
        { ...reply, tool_calls: [call] },
        call.id,
      );
    }

    const fallback = this.fromPromptJson(reply.content);
    if (fallback) {
      return fallback;
    }
    return { action: { kind: 'final', content: reply.content ?? '' }, response: reply };
  }

  /** 兜底：文本里的 prompt-JSON → call 或 final；取不到返回 undefined */
  private fromPromptJson(content: string | null): PlanResult | undefined {
    const json = parsePromptJson(content);
    if (!json) {
      return undefined;
    }
    if (typeof json.tool === 'string' && json.tool.length > 0) {
      const input = json.arguments ?? {};
      const toolCallId = `fallback_${randomUUID()}`;
      // 合成 tool_calls，使 role=tool 回填与主路径格式一致
      const toolCall: LlmToolCall = {
        id: toolCallId,
        type: 'function',
        function: { name: json.tool, arguments: JSON.stringify(input) },
      };
      return this.toCallResult(
        { kind: 'call', name: json.tool, input },
        { role: 'assistant', content, tool_calls: [toolCall] },
        toolCallId,
      );
    }
    if (typeof json.final === 'string') {
      return {
        action: { kind: 'final', content: json.final },
        response: { role: 'assistant', content },
      };
    }
    return undefined;
  }

  private toCallResult(action: PlanAction, response: LlmMessage, toolCallId: string): PlanResult {
    return { action, response, toolCallId };
  }
}
