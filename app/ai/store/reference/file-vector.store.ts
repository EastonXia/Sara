import { mkdir, readFile, rename, writeFile } from 'fs/promises';
import { join } from 'path';
import type { VectorHit, VectorRecord, VectorStore } from '../store.interface';

/** 落盘文件名。所有记录放在同一个 JSON 数组里 */
const INDEX_FILE = 'index.json';

/**
 * 向量索引唯一实现：文件版，单个 JSON 文件保存全部记录，查询为暴力余弦扫描。
 * 不是 Nest Provider，由 StoreModule 工厂 new FileVectorStore(path)。
 * 进程内不缓存记录，每次读写都以文件为准，重启后索引直接可用。
 */
export class FileVectorStore implements VectorStore {
  /** 串行化写操作，避免同进程内并发 upsert 互相覆盖 */
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly rootDir: string) {}

  upsert(records: VectorRecord[]): Promise<void> {
    const task = this.writeChain.then(() => this.doUpsert(records));
    this.writeChain = task.catch(() => undefined);
    return task;
  }

  async query(embedding: number[], topK: number): Promise<VectorHit[]> {
    if (!Number.isInteger(topK) || topK <= 0) {
      throw new Error(`topK 必须是正整数：${topK}`);
    }
    const records = await this.readAll();
    return records
      .map(record => {
        if (record.embedding.length !== embedding.length) {
          throw new Error(
            `向量维度不一致：查询 ${embedding.length} 维，记录 ${record.id} 为 ${record.embedding.length} 维（索引可能由其他 embedding 模型生成，需重灌）`,
          );
        }
        return { record, score: cosine(embedding, record.embedding) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map(({ record, score }) => ({
        id: record.id,
        docId: record.docId,
        text: record.text,
        score,
        ...(record.meta ? { meta: record.meta } : {}),
      }));
  }

  private async doUpsert(records: VectorRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    const incomingDocIds = new Set(records.map(record => record.docId));
    const kept = (await this.readAll()).filter(record => !incomingDocIds.has(record.docId));
    const next = [...kept, ...records];

    await mkdir(this.rootDir, { recursive: true });
    const file = this.fileOf();
    // 先写临时文件再 rename，避免读到半截 JSON
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(next), 'utf8');
    await rename(tmp, file);
  }

  private async readAll(): Promise<VectorRecord[]> {
    try {
      const raw = await readFile(this.fileOf(), 'utf8');
      return JSON.parse(raw) as VectorRecord[];
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }

  private fileOf(): string {
    return join(this.rootDir, INDEX_FILE);
  }
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) {
    return 0;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
