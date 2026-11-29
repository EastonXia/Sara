/**
 * Embedding Provider 接口。框架内置 OpenAI 兼容实现放在 providers/，
 * demo 可实现本接口并通过 ai.embedding.models.<name>.use 注册，框架代码不改。
 */
export interface EmbeddingProvider {
  /** 批量向量化，返回与 texts 等长、同序的向量 */
  embed(texts: string[]): Promise<number[][]>;
}

/** 单个 model 的配置。两种写法二选一，与 ai.llm.models 同构。 */
export interface EmbeddingModelConfig {
  provider?: string;
  /** 自定义实现：绝对路径，框架加载其导出的 EmbeddingProvider，不校验下面几项 */
  use?: string;
  baseURL?: string;
  model?: string;
  apiKey?: string;
  /** 每批发送的文本条数，缺省 16 */
  batchSize?: number;
  /** 单批失败（网络 / 429 / 5xx）的最大重试次数，缺省 2 */
  maxRetries?: number;
}

/** ai.embedding 配置段 */
export interface EmbeddingConfig {
  default: string;
  models: Record<string, EmbeddingModelConfig>;
}
