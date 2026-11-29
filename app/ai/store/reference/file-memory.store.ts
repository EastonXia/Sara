import { mkdir, readFile, rename, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import type { MemoryStore, ThreadCheckpoint } from '../store.interface';

/** threadId 来自客户端输入，必须白名单校验，防止路径穿越 */
const THREAD_ID_PATTERN = /^[A-Za-z0-9-]+$/;

/**
 * MemoryStore 唯一实现：文件版，每个 threadId 一个 JSON 文件。
 * 不是 Nest Provider，由 StoreModule 工厂 new FileMemoryStore(path)。
 */
export class FileMemoryStore implements MemoryStore {
  constructor(private readonly rootDir: string) {}

  async save(checkpoint: ThreadCheckpoint): Promise<void> {
    this.assertThreadId(checkpoint.threadId);
    await mkdir(this.rootDir, { recursive: true });
    const file = this.fileOf(checkpoint.threadId);
    // 先写临时文件再 rename，避免读到半截 JSON
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(checkpoint, null, 2), 'utf8');
    await rename(tmp, file);
  }

  async load(threadId: string): Promise<ThreadCheckpoint | undefined> {
    if (!THREAD_ID_PATTERN.test(threadId)) {
      return undefined;
    }
    try {
      const raw = await readFile(this.fileOf(threadId), 'utf8');
      return JSON.parse(raw) as ThreadCheckpoint;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined;
      }
      throw err;
    }
  }

  async delete(threadId: string): Promise<void> {
    this.assertThreadId(threadId);
    try {
      await unlink(this.fileOf(threadId));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  private fileOf(threadId: string): string {
    return join(this.rootDir, `${threadId}.json`);
  }

  private assertThreadId(threadId: string): void {
    if (!THREAD_ID_PATTERN.test(threadId)) {
      throw new Error(`invalid threadId: ${threadId}`);
    }
  }
}
