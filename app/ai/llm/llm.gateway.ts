import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import type { LlmChatOptions, LlmMessage } from './llm.interface';
import { resolveLlmProvider } from './internal/load-llm-config';

/** LLM 统一入口，只暴露 chat()。选哪个 provider 由 ai.llm.default 决定。 */
@Injectable()
export class LlmGateway {
  constructor(private readonly config: ConfigService) {}

  chat(messages: LlmMessage[], options: LlmChatOptions & { stream: true }): AsyncIterable<string>;
  chat(messages: LlmMessage[], options?: LlmChatOptions & { stream?: false }): Promise<string>;
  chat(messages: LlmMessage[], options: LlmChatOptions = {}): Promise<string> | AsyncIterable<string> {
    const provider = resolveLlmProvider(this.config);
    return options.stream ? provider.streamChat(messages, options) : provider.chat(messages, options);
  }

  /**
   * 返回完整 assistant 消息（含 tool_calls）。Provider 未实现 chatMessage 时退化为纯文本，
   * tools 不生效，由 Planner 的 prompt-JSON 兜底接管。
   */
  async chatMessage(messages: LlmMessage[], options: LlmChatOptions = {}): Promise<LlmMessage> {
    const provider = resolveLlmProvider(this.config);
    if (provider.chatMessage) {
      return provider.chatMessage(messages, options);
    }
    const content = await provider.chat(messages, options);
    return { role: 'assistant', content };
  }
}
