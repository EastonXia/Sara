import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import { resolveEmbeddingProvider } from './internal/load-embedding-config';

/** Embedding 统一入口，只暴露 embed()。选哪个 provider 由 ai.embedding.default 决定。 */
@Injectable()
export class EmbeddingGateway {
  constructor(private readonly config: ConfigService) {}

  /** 批量向量化；空数组直接返回空数组，不解析 provider、不发请求 */
  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    const provider = resolveEmbeddingProvider(this.config);
    return provider.embed(texts);
  }
}
