import type { EmbeddingProvider } from '../embedding.interface';

export interface OpenAiCompatibleEmbeddingOptions {
  /** 形如 https://xxx/v1，末尾追加 /embeddings */
  baseURL: string;
  apiKey: string;
  model: string;
  batchSize?: number;
  maxRetries?: number;
}

const DEFAULT_BATCH_SIZE = 16;
const DEFAULT_MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 500;

interface EmbeddingsResponse {
  data?: Array<{ index?: number; embedding?: number[] }>;
}

/** 单次 HTTP 失败。status 为 undefined 表示网络层失败（无响应） */
class EmbeddingHttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

function isRetryable(err: unknown): boolean {
  if (!(err instanceof EmbeddingHttpError)) {
    return false;
  }
  return err.status === undefined || err.status === 429 || err.status >= 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * OpenAI 兼容协议 Embedding Provider：POST {baseURL}/embeddings，按 batchSize 分批。
 * 单批遇到网络错误 / 429 / 5xx 指数退避重试，超过 maxRetries 后抛出。
 * 框架不含任何厂商分支，厂商差异由 demo 配置（baseURL / model）承载。
 */
export class OpenAiCompatibleEmbeddingProvider implements EmbeddingProvider {
  private readonly batchSize: number;
  private readonly maxRetries: number;

  constructor(private readonly options: OpenAiCompatibleEmbeddingOptions) {
    this.batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += this.batchSize) {
      const batch = texts.slice(start, start + this.batchSize);
      vectors.push(...(await this.embedBatchWithRetry(batch)));
    }
    return vectors;
  }

  private async embedBatchWithRetry(batch: string[]): Promise<number[][]> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.request(batch);
      } catch (err) {
        if (!isRetryable(err) || attempt >= this.maxRetries) {
          throw err;
        }
        await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
      }
    }
  }

  private async request(batch: string[]): Promise<number[][]> {
    const url = `${this.options.baseURL.replace(/\/+$/, '')}/embeddings`;

    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({ model: this.options.model, input: batch }),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new EmbeddingHttpError(`Embedding 请求网络失败：${reason}`);
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new EmbeddingHttpError(`Embedding 请求失败：HTTP ${res.status} ${detail.slice(0, 300)}`, res.status);
    }

    const body = (await res.json()) as EmbeddingsResponse;
    const items = body.data ?? [];
    if (items.length !== batch.length || items.some(item => !Array.isArray(item.embedding))) {
      throw new Error(`Embedding 响应与请求不匹配：期望 ${batch.length} 条向量`);
    }
    // 按 index 还原输入顺序，不信任返回数组的原始顺序
    return [...items]
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map(item => item.embedding as number[]);
  }
}
