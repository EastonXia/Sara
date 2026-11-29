import * as path from 'path';
import type { ConfigService } from '../../../config/config.service';
import { loadUseExport } from '../../common/load-use-export';
import { DefaultChunker } from '../chunker';
import type { Chunker, RagOptions, ResolvedRagOptions } from '../rag.interface';

/** 框架默认值。业务在 ai.rag 中覆盖任一字段即可，框架源码不需要改 */
const DEFAULT_RAG_OPTIONS: ResolvedRagOptions = {
  chunk: { size: 500, overlap: 50 },
  topK: 4,
  tool: {
    name: 'retrieve',
    description: '从私有知识库检索相关片段；回答必须引用返回的 docId/text',
  },
};

/** ai.rag.fixtures.path 与 ai.store.vector.fixturesPath 都未配置时的 demo 相对路径（相对 process.cwd()） */
const DEFAULT_FIXTURES_PATH = 'demo/fixtures/rag';

interface AiRagConfigRoot {
  rag?: RagOptions;
  store?: { vector?: { fixturesPath?: unknown } };
}

/**
 * 文档灌库目录。优先 ai.store.vector.fixturesPath（与 trace / vector 存储同级），
 * 缺省再读 ai.rag.fixtures.path，最后 fallback 到 demo 相对路径。返回绝对路径。
 */
export function resolveRagFixturesPath(config: ConfigService): string {
  const ai = config.get<AiRagConfigRoot>('ai');
  const candidates: Array<{ key: string; value: unknown }> = [
    { key: 'ai.store.vector.fixturesPath', value: ai?.store?.vector?.fixturesPath },
    { key: 'ai.rag.fixtures.path', value: ai?.rag?.fixtures?.path },
  ];
  for (const { key, value } of candidates) {
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error(`${key} 必须是非空字符串路径`);
    }
    return path.resolve(process.cwd(), value);
  }
  return path.resolve(process.cwd(), DEFAULT_FIXTURES_PATH);
}

/** 读取 ai.rag 并与框架默认值合并，校验后返回可直接使用的配置 */
export function resolveRagOptions(config: ConfigService): ResolvedRagOptions {
  const rag = config.get<AiRagConfigRoot>('ai')?.rag ?? {};

  const size = rag.chunk?.size ?? DEFAULT_RAG_OPTIONS.chunk.size;
  const overlap = rag.chunk?.overlap ?? DEFAULT_RAG_OPTIONS.chunk.overlap;
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error('ai.rag.chunk.size 必须是正整数');
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new Error('ai.rag.chunk.overlap 必须是 [0, size) 内的整数');
  }

  const topK = rag.topK ?? DEFAULT_RAG_OPTIONS.topK;
  if (!Number.isInteger(topK) || topK <= 0) {
    throw new Error('ai.rag.topK 必须是正整数');
  }

  const name = rag.tool?.name ?? DEFAULT_RAG_OPTIONS.tool.name;
  const description = rag.tool?.description ?? DEFAULT_RAG_OPTIONS.tool.description;
  if (typeof name !== 'string' || name.length === 0) {
    throw new Error('ai.rag.tool.name 必须是非空字符串');
  }
  if (typeof description !== 'string' || description.length === 0) {
    throw new Error('ai.rag.tool.description 必须是非空字符串');
  }

  return { chunk: { size, overlap }, topK, tool: { name, description } };
}

/**
 * 解析切分器。配了 ai.rag.chunker.use 则加载业务实现（框架默认让位）；否则用框架默认 DefaultChunker，
 * 参数取自 options.chunk（即 ai.rag.chunk 与默认值的合并结果）。
 */
export function resolveChunker(config: ConfigService, options: ResolvedRagOptions): Chunker {
  const use = config.get<AiRagConfigRoot>('ai')?.rag?.chunker?.use;
  if (use !== undefined) {
    return loadUseExport<Chunker>('ai.rag.chunker', use, ['chunk'], options);
  }
  return new DefaultChunker(options.chunk);
}
