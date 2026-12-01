import { Inject, Injectable } from '@nestjs/common';
import { readFile } from 'fs/promises';
import * as fs from 'fs';
import * as glob from 'glob';
import * as path from 'path';
import { ConfigService } from '../../config/config.service';
import { VECTOR_STORE, type VectorRecord, type VectorStore } from '../store/store.interface';
import type { Chunker, RagHit, ResolvedRagOptions } from './rag.interface';
import { resolveChunker, resolveRagOptions } from './internal/load-rag-config';
import { resolveEmbedder } from './internal/load-embedding-config';

/** 灌库时收集的文本文件后缀 */
const TEXT_FILE_PATTERN = '**/*.{md,txt}';

export interface IngestResult {
  /** 实际产生切片的文档数 */
  ingested: number;
  /** 写入向量索引的切片总数 */
  chunks: number;
}

/**
 * RAG 检索：灌库（目录 → 切分 → 向量化 → 写入 VectorStore）与检索（query → 向量 → topK）。
 * 切分参数、topK 均来自 ai.rag 配置；索引与切片全部经 VectorStore 读写，本服务不缓存任何数据。
 */
@Injectable()
export class RetrieverService {
  private readonly options: ResolvedRagOptions;
  private readonly chunker: Chunker;

  constructor(
    private readonly configService: ConfigService,
    @Inject(VECTOR_STORE) private readonly store: VectorStore,
  ) {
    this.options = resolveRagOptions(configService);
    this.chunker = resolveChunker(configService, this.options);
  }

  /**
   * 灌库：扫描 dir 下的 *.md / *.txt，逐文件切分后批量向量化并写入 VectorStore。
   * docId 为相对 dir 的 POSIX 路径；同一 docId 的旧切片由 VectorStore.upsert 整体替换。
   * 切分为 0 段的文档不写入（其旧切片不会被清理，需要时请删除索引目录后重灌）。
   */
  async ingestFromDirectory(dir: string): Promise<IngestResult> {
    const files = listTextFiles(dir);

    const pending: Array<{ docId: string; text: string; index: number; meta?: Record<string, unknown> }> = [];
    let ingested = 0;
    for (const file of files) {
      const docId = path.relative(dir, file).split(path.sep).join('/');
      const content = await readFile(file, 'utf8');
      const chunks = this.chunker.chunk(content, { docId });
      if (chunks.length === 0) {
        continue;
      }
      ingested += 1;
      for (const chunk of chunks) {
        pending.push({ docId, text: chunk.text, index: chunk.index, meta: chunk.meta });
      }
    }

    if (pending.length === 0) {
      return { ingested: 0, chunks: 0 };
    }

    const vectors = await resolveEmbedder(this.configService).embed(pending.map(item => item.text));
    if (vectors.length !== pending.length) {
      throw new Error(`embedding 返回数量不一致：期望 ${pending.length}，实际 ${vectors.length}`);
    }

    const records: VectorRecord[] = pending.map((item, i) => ({
      id: `${item.docId}#${item.index}`,
      docId: item.docId,
      text: item.text,
      embedding: vectors[i],
      ...(item.meta ? { meta: item.meta } : {}),
    }));
    await this.store.upsert(records);

    return { ingested, chunks: records.length };
  }

  /** 检索：query 向量化后取 topK 条命中。topK 缺省取 ai.rag.topK。 */
  async retrieve(query: string, topK?: number): Promise<RagHit[]> {
    const text = query.trim();
    if (text.length === 0) {
      throw new Error('retrieve: query 不能为空');
    }
    const [vector] = await resolveEmbedder(this.configService).embed([text]);
    if (!vector) {
      throw new Error('retrieve: embedding 未返回查询向量');
    }
    return this.store.query(vector, topK ?? this.options.topK);
  }
}

/** 列出目录下的文本文件（绝对路径，排序稳定）。目录不存在直接报错，避免静默灌空库。 */
function listTextFiles(dir: string): string[] {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`rag ingest: 目录不存在或不是目录：${dir}`);
  }
  return glob.sync(TEXT_FILE_PATTERN, { cwd: dir, nodir: true, absolute: true });
}
