import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ConfigService } from '../../config/config.service';
import type { LlmMessage } from '../llm/llm.interface';
import type { MemoryEntry, ThreadCheckpoint } from '../store/store.interface';
import { resolveMemoryMaxTurns } from './internal/load-memory-config';

/** Thread 与对话窗口。纯逻辑，不直接读写存储（经 CheckpointService）。 */
@Injectable()
export class ThreadService {
  constructor(private readonly config: ConfigService) {}

  /** 生成新的 threadId（UUID） */
  createThread(): string {
    return randomUUID();
  }

  /** 有则原样返回，无则新建。已有 id 不会被替换 */
  ensureThread(threadId?: string): string {
    return threadId ?? this.createThread();
  }

  /** 把 checkpoint 中的 user / assistant turns 转成 LLM 消息（插入 system 之后、当前 user input 之前） */
  buildContextMessages(checkpoint: ThreadCheckpoint): LlmMessage[] {
    return checkpoint.messages
      .filter(m => m.role === 'user' || m.role === 'assistant')
      .map(m => ({ role: m.role, content: m.content }));
  }

  /**
   * 滑动窗口：保留最近 N 条消息。N 是消息条数（一条 user / 一条 assistant 各算 1）。
   * maxTurns 缺省时取 ai.store.memory.maxTurns（框架默认 20），不允许全量放行。
   */
  truncate(messages: MemoryEntry[], maxTurns?: number): MemoryEntry[] {
    const n = maxTurns ?? resolveMemoryMaxTurns(this.config);
    if (!Number.isInteger(n) || n <= 0) {
      throw new Error(`maxTurns 必须是正整数: ${String(n)}`);
    }
    return messages.slice(-n);
  }

  /** 追加一轮对话（user + assistant）。返回新对象，不截断；截断由调用方在落盘前完成 */
  appendTurn(checkpoint: ThreadCheckpoint, user: string, assistant: string): ThreadCheckpoint {
    return {
      ...checkpoint,
      messages: [
        ...checkpoint.messages,
        { role: 'user', content: user },
        { role: 'assistant', content: assistant },
      ],
      updatedAt: Date.now(),
    };
  }
}
