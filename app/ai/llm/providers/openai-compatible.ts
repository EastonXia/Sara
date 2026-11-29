import type { LlmChatOptions, LlmMessage, LlmProvider, LlmToolCall } from '../llm.interface';

export interface OpenAiCompatibleOptions {
  /** 形如 https://xxx/v1，末尾追加 /chat/completions */
  baseURL: string;
  apiKey: string;
  /** options.model 为空时使用的默认 model */
  model: string;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null; tool_calls?: LlmToolCall[] } }>;
}

interface ChatCompletionChunk {
  choices?: Array<{ delta?: { content?: string | null } }>;
}

/** 取出 SSE 行里的 data 载荷；非 data 行返回 undefined */
function readSsePayload(line: string): string | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) {
    return undefined;
  }
  return trimmed.slice('data:'.length).trim();
}

/**
 * OpenAI 兼容协议 Provider：POST {baseURL}/chat/completions，支持非流式与 SSE 流式。
 * 框架不含任何厂商分支，厂商差异由 demo 配置（baseURL / model）承载。
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  constructor(private readonly options: OpenAiCompatibleOptions) {}

  async chat(messages: LlmMessage[], options: LlmChatOptions = {}): Promise<string> {
    const res = await this.request(messages, options, false);
    const body = (await res.json()) as ChatCompletionResponse;
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('LLM 响应缺少 choices[0].message.content');
    }
    return content;
  }

  /** 返回完整 assistant 消息，保留 tool_calls（供 Planner 走主路径） */
  async chatMessage(messages: LlmMessage[], options: LlmChatOptions = {}): Promise<LlmMessage> {
    const res = await this.request(messages, options, false);
    const body = (await res.json()) as ChatCompletionResponse;
    const message = body.choices?.[0]?.message;
    if (!message) {
      throw new Error('LLM 响应缺少 choices[0].message');
    }
    const toolCalls = message.tool_calls;
    return {
      role: 'assistant',
      content: message.content ?? null,
      ...(toolCalls && toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    };
  }

  async *streamChat(messages: LlmMessage[], options: LlmChatOptions = {}): AsyncIterable<string> {
    const res = await this.request(messages, options, true);
    if (!res.body) {
      throw new Error('LLM 流式响应没有 body');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;

    while (!finished) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });

      const lines = buffer.split('\n');
      buffer = done ? '' : (lines.pop() ?? '');

      for (const line of lines) {
        const payload = readSsePayload(line);
        if (payload === undefined || payload === '') {
          continue;
        }
        if (payload === '[DONE]') {
          finished = true;
          break;
        }
        const chunk = JSON.parse(payload) as ChatCompletionChunk;
        const text = chunk.choices?.[0]?.delta?.content;
        if (text) {
          yield text;
        }
      }

      if (done) {
        break;
      }
    }

    if (finished) {
      await reader.cancel();
    }
  }

  private async request(messages: LlmMessage[], options: LlmChatOptions, stream: boolean): Promise<Response> {
    const url = `${this.options.baseURL.replace(/\/+$/, '')}/chat/completions`;
    const body = {
      model: options.model ?? this.options.model,
      messages,
      stream,
      ...(options.tools && options.tools.length > 0 ? { tools: options.tools } : {}),
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.options.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`LLM 请求失败：HTTP ${res.status} ${detail.slice(0, 300)}`);
    }
    return res;
  }
}
