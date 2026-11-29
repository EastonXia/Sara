import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Step, TraceRun } from '../runtime/runtime.types';
import { TRACE_STORE, type TraceStore } from '../store/store.interface';

/**
 * 每次 run 的步骤记录。旁路：只记录、不参与任何决策；落盘失败只打日志，不影响 run。
 * run 对象由调用方（Orchestrator）持有，本服务不保存任何模块级状态。
 */
@Injectable()
export class TraceService {
  constructor(@Inject(TRACE_STORE) private readonly store: TraceStore) {}

  createRun(init: { agent: string; input: string; threadId: string }): TraceRun {
    return {
      runId: randomUUID(),
      threadId: init.threadId,
      agent: init.agent,
      input: init.input,
      status: 'running',
      output: '',
      steps: [],
      createdAt: new Date().toISOString(),
    };
  }

  addStep(run: TraceRun, step: Step): void {
    run.steps.push(step);
  }

  async finish(run: TraceRun, output: string): Promise<void> {
    run.output = output;
    run.status = 'done';
    run.finishedAt = new Date().toISOString();
    await this.persist(run);
  }

  async fail(run: TraceRun, err: unknown): Promise<void> {
    run.status = 'failed';
    run.error = err instanceof Error ? err.message : String(err);
    run.finishedAt = new Date().toISOString();
    await this.persist(run);
  }

  load(runId: string): Promise<TraceRun | undefined> {
    return this.store.load(runId);
  }

  private async persist(run: TraceRun): Promise<void> {
    try {
      await this.store.save(run);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.log(`[trace] save failed for run ${run.runId}: ${message}`);
    }
  }
}
