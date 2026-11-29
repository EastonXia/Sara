import { Inject, Injectable } from '@nestjs/common';
import { MEMORY_STORE, type MemoryStore, type ThreadCheckpoint } from '../store/store.interface';

/** Checkpoint 保存与恢复，经 MemoryStore。只持久化对话 turns，不存 steps。 */
@Injectable()
export class CheckpointService {
  constructor(@Inject(MEMORY_STORE) private readonly store: MemoryStore) {}

  async load(threadId: string): Promise<ThreadCheckpoint | null> {
    return (await this.store.load(threadId)) ?? null;
  }

  async save(checkpoint: ThreadCheckpoint): Promise<void> {
    await this.store.save(checkpoint);
  }
}
