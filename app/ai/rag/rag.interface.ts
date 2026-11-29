/** 一段切分结果。index 为该文档内的顺序号（从 0 起）。 */
export interface Chunk {
  text: string;
  index: number;
  meta?: Record<string, unknown>;
}

/**
 * 切分器契约。框架提供默认实现（chunker.ts）；业务可通过 ai.rag.chunker.use 整体替换。
 * 切分粒度等参数由实现自行从配置读取，框架不替业务决定。
 */
export interface Chunker {
  chunk(text: string, meta?: Record<string, unknown>): Chunk[];
}

/** 业务可覆盖的 RAG 配置段（ai.rag），所有字段可选，缺省由框架默认值补齐 */
export interface RagOptions {
  chunk?: { size?: number; overlap?: number };
  topK?: number;
  tool?: { name?: string; description?: string };
  chunker?: { use?: string };
  fixtures?: { path?: string };
}

/** 与框架默认值合并后的 RAG 配置，供运行时直接使用 */
export interface ResolvedRagOptions {
  chunk: { size: number; overlap: number };
  topK: number;
  tool: { name: string; description: string };
}

/** 检索命中（retriever 返回、retrieve tool 输出的单条结果） */
export interface RagHit {
  id: string;
  docId: string;
  text: string;
  score: number;
  meta?: Record<string, unknown>;
}
