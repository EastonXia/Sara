/**
 * Store 接口（框架无状态：所有事实来源经此接口读写，实现由 demo 注入）。
 * 字段在对应 T 中填充。
 */
import type { TraceRun } from '../runtime/runtime.types';

/** Trace 持久化注入 token（StoreModule 绑定实现） */
export const TRACE_STORE = 'TRACE_STORE';

/** 向量索引注入 token（StoreModule 绑定实现） */
export const VECTOR_STORE = 'VECTOR_STORE';

/** 会话记忆注入 token（StoreModule 绑定实现） */
export const MEMORY_STORE = 'MEMORY_STORE';

/** Trace 持久化：每个 runId 一份记录 */
export interface TraceStore {
  save(run: TraceRun): Promise<void>;
  load(runId: string): Promise<TraceRun | undefined>;
}

/** 会话中的一条对话消息。只存 user / assistant turns，不存 steps */
export interface MemoryEntry {
  role: 'user' | 'assistant';
  content: string;
}

/** 单个 Thread 的 Checkpoint：对话 turns 快照 */
export interface ThreadCheckpoint {
  threadId: string;
  messages: MemoryEntry[];
  /** 毫秒时间戳 */
  updatedAt: number;
}

/** 会话记忆 / Thread / Checkpoint 持久化：每个 threadId 一份记录 */
export interface MemoryStore {
  save(checkpoint: ThreadCheckpoint): Promise<void>;
  load(threadId: string): Promise<ThreadCheckpoint | undefined>;
  delete?(threadId: string): Promise<void>;
}

/** 向量索引中的一条切片记录 */
export interface VectorRecord {
  id: string;
  /** 所属文档 id。同一 docId 的记录作为一个整体维护，见 VectorStore.upsert */
  docId: string;
  text: string;
  embedding: number[];
  meta?: Record<string, unknown>;
}

/** 检索命中：不含 embedding，附相似度分数（余弦，越大越相关） */
export interface VectorHit {
  id: string;
  docId: string;
  text: string;
  score: number;
  meta?: Record<string, unknown>;
}

/** 向量索引持久化 */
export interface VectorStore {
  /**
   * 写入一批记录。语义是按 docId 整体替换：对本批出现的每个 docId，先删除其已有记录，再写入本批记录。
   * 这样重灌（如改了 ai.rag.chunk）不会残留旧切片。
   */
  upsert(records: VectorRecord[]): Promise<void>;
  /** 按余弦相似度取 topK 条，降序返回 */
  query(embedding: number[], topK: number): Promise<VectorHit[]>;
}
