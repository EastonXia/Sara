import { Injectable } from '@nestjs/common';
import type { ResolvedAgent } from '../agent/agent.interface';
import { SkillScannerService } from '../skill/skill-scanner.service';
import type { ToolSource } from '../tool/tool.interface';
import { ToolRegistryService } from '../tool/tool-registry.service';
import type { PlanAction } from './runtime.types';

export type CallAction = Extract<PlanAction, { kind: 'call' }>;

/** 执行结果。失败也是结构化结果，交给 observe 回填给模型，不抛出到 run 外。source 仅 tool 类型有值。 */
export type ExecOutcome =
  | { ok: true; kind: 'skill' | 'tool'; name: string; input: unknown; data: unknown; source?: ToolSource }
  | {
      ok: false;
      kind: 'skill' | 'tool' | 'unknown';
      name: string;
      input: unknown;
      code: string;
      message: string;
      source?: ToolSource;
    };

/**
 * 执行器：只按名字分派到 SkillScanner 或 ToolRegistry，且只允许 agent 声明过的名字。
 * 未知 / 未授权 → UNKNOWN_TOOL；参数错误 → INVALID_ARGUMENTS；执行抛错 → EXECUTION_FAILED。
 */
@Injectable()
export class ExecutorService {
  constructor(
    private readonly skills: SkillScannerService,
    private readonly tools: ToolRegistryService,
  ) {}

  async execute(call: CallAction, agent: ResolvedAgent): Promise<ExecOutcome> {
    const { name, input } = call;

    if (agent.skills.includes(name)) {
      const skill = this.skills.get(name);
      if (skill) {
        return this.run('skill', call, () => skill.execute(input, {}));
      }
    }
    if (agent.tools.includes(name)) {
      const tool = this.tools.get(name);
      if (tool) {
        return this.run('tool', call, () => tool.execute(input), tool.source);
      }
    }

    return {
      ok: false,
      kind: 'unknown',
      name,
      input,
      code: 'UNKNOWN_TOOL',
      message: `未知或未授权的 tool/skill：${name}`,
    };
  }

  private async run(
    kind: 'skill' | 'tool',
    call: CallAction,
    invoke: () => Promise<unknown>,
    source?: ToolSource,
  ): Promise<ExecOutcome> {
    const { name, input } = call;
    if (call.error !== undefined) {
      return { ok: false, kind, name, input, code: 'INVALID_ARGUMENTS', message: call.error, source };
    }
    try {
      const data = await invoke();
      return { ok: true, kind, name, input, data, source };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, kind, name, input, code: 'EXECUTION_FAILED', message, source };
    }
  }
}

/** 观察结果：模型在 role=tool 消息中看到的内容（结构化形态） */
export type Observation = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string } };

export function toObservation(outcome: ExecOutcome): Observation {
  return outcome.ok
    ? { ok: true, data: outcome.data ?? null }
    : { ok: false, error: { code: outcome.code, message: outcome.message } };
}
