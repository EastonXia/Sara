import { mkdir, readFile, rename, writeFile } from 'fs/promises';
import { join } from 'path';
import type { TraceRun } from '../../runtime/runtime.types';
import type { TraceStore } from '../store.interface';

/** runId 由框架生成（UUID），这里再做一次白名单校验，防止路径穿越 */
const RUN_ID_PATTERN = /^[A-Za-z0-9-]+$/;

/**
 * Trace 唯一实现：文件版，每个 runId 一个 JSON 文件。
 * 不是 Nest Provider，由 StoreModule 工厂 new FileTraceStore(path)。
 */
export class FileTraceStore implements TraceStore {
  constructor(private readonly rootDir: string) {}

  async save(run: TraceRun): Promise<void> {
    this.assertRunId(run.runId);
    await mkdir(this.rootDir, { recursive: true });
    const file = this.fileOf(run.runId);
    // 先写临时文件再 rename，避免读到半截 JSON
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(run, null, 2), 'utf8');
    await rename(tmp, file);
  }

  async load(runId: string): Promise<TraceRun | undefined> {
    if (!RUN_ID_PATTERN.test(runId)) {
      return undefined;
    }
    try {
      const raw = await readFile(this.fileOf(runId), 'utf8');
      return JSON.parse(raw) as TraceRun;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined;
      }
      throw err;
    }
  }

  private fileOf(runId: string): string {
    return join(this.rootDir, `${runId}.json`);
  }

  private assertRunId(runId: string): void {
    if (!RUN_ID_PATTERN.test(runId)) {
      throw new Error(`invalid runId: ${runId}`);
    }
  }
}
