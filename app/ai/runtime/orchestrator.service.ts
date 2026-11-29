import { Injectable } from '@nestjs/common';
import type { ResolvedAgent } from '../agent/agent.interface';
import { AgentScannerService } from '../agent/agent-scanner.service';
import { GuardrailService } from '../guardrail/guardrail.service';
import type { LlmMessage, LlmToolDeclaration } from '../llm/llm.interface';
import { CheckpointService } from '../memory/checkpoint.service';
import { ThreadService } from '../memory/thread.service';
import { SkillScannerService } from '../skill/skill-scanner.service';
import type { ThreadCheckpoint } from '../store/store.interface';
import { TraceService } from '../trace/trace.service';
import { ToolRegistryService } from '../tool/tool-registry.service';
import { ExecutorService, toObservation } from './executor.service';
import { PlannerService } from './planner.service';
import { MAX_ITERATIONS, type RunResult, type Step, type TraceRun } from './runtime.types';

/** run 过程中的旁路回调（流式端点用于逐步推送 step），不影响决策 */
export interface RunHooks {
  onStep?(step: Step): void;
}

/** 输入被护栏拦截时返回给用户的固定文案（不进入模型，不写入会话记忆） */
export const GUARDRAIL_REFUSAL = '抱歉，该请求包含不允许的内容，已被安全策略拦截。';

/**
 * Orchestrator：轮次循环，产出 runId / output / steps。
 * 只依赖框架能力（Agent 声明、Skill、Tool、Planner、Executor、Trace、Guardrail），不依赖任何 demo 业务。
 *
 * 入口：guardrail.check(input)。不安全则直接写 guardrail step 并结束，不调 Planner / LLM。
 * 安全则进入轮次循环：plan → push assistant → execute → push role=tool（tool_call_id）→ trace。
 * messages 只在本次 run 内存在；事实来源是 Trace（经 Store 落盘）。
 */
@Injectable()
export class OrchestratorService {
  constructor(
    private readonly agents: AgentScannerService,
    private readonly skills: SkillScannerService,
    private readonly tools: ToolRegistryService,
    private readonly planner: PlannerService,
    private readonly executor: ExecutorService,
    private readonly trace: TraceService,
    private readonly thread: ThreadService,
    private readonly checkpoint: CheckpointService,
    private readonly guardrail: GuardrailService,
  ) {}

  /**
   * 单次运行。threadId 缺省时新建会话；有则沿用其历史（窗口由 ai.store.memory.maxTurns 决定）。
   */
  async run(agentName: string, input: string, hooks: RunHooks = {}, threadId?: string): Promise<RunResult> {
    const agent = this.agents.get(agentName);
    if (!agent) {
      throw new Error(`agent not found: ${agentName}`);
    }
    const toolSchema = this.buildToolSchema(agent);

    const id = this.thread.ensureThread(threadId);

    // 护栏前置：不安全输入不进入 Planner / LLM，也不写入会话记忆；拦截过程写入 Trace
    const verdict = this.guardrail.check(input);
    if (!verdict.safe) {
      const blocked = this.trace.createRun({ agent: agent.name, input, threadId: id });
      const onBlocked = (step: Step): void => {
        this.trace.addStep(blocked, step);
        hooks.onStep?.(step);
      };
      onBlocked({ type: 'guardrail', round: 0, error: verdict.reason });
      await this.trace.finish(blocked, GUARDRAIL_REFUSAL);
      return this.toResult(blocked);
    }

    const stored = await this.checkpoint.load(id);
    const checkpoint: ThreadCheckpoint = stored ?? { threadId: id, messages: [], updatedAt: Date.now() };
    const history = this.thread.truncate(checkpoint.messages);
    const contextMessages = this.thread.buildContextMessages({ ...checkpoint, messages: history });

    const run = this.trace.createRun({ agent: agent.name, input, threadId: id });
    const record = (step: Step): void => {
      this.trace.addStep(run, step);
      hooks.onStep?.(step);
    };

    const messages: LlmMessage[] = [
      { role: 'system', content: agent.prompt },
      ...contextMessages,
      { role: 'user', content: input },
    ];

    try {
      for (let round = 1; round <= MAX_ITERATIONS; round += 1) {
        const plan = await this.planner.plan(messages, { tools: toolSchema, model: agent.model });
        messages.push(plan.response);

        if (plan.action.kind === 'final') {
          record({ type: 'plan', round });
          record({ type: 'final', round, output: plan.action.content });
          await this.commitTurn(checkpoint, input, plan.action.content);
          await this.trace.finish(run, plan.action.content);
          return this.toResult(run);
        }

        const { action } = plan;
        const toolCallId = plan.toolCallId;
        if (!toolCallId) {
          throw new Error('planner 返回 call 动作但缺少 toolCallId');
        }
        record({ type: 'plan', round, name: action.name, toolCallId, input: action.input });

        const outcome = await this.executor.execute(action, agent);
        const kind = outcome.kind;
        if (kind !== 'unknown') {
          record({
            type: kind,
            round,
            name: outcome.name,
            toolCallId,
            source: outcome.source,
            input: outcome.input,
            output: outcome.ok ? outcome.data : undefined,
            error: outcome.ok ? undefined : outcome.message,
          });
        }
        const observation = toObservation(outcome);
        record({
          type: 'observe',
          round,
          name: outcome.name,
          toolCallId,
          output: observation,
          error: outcome.ok ? undefined : outcome.message,
        });
        messages.push({ role: 'tool', tool_call_id: toolCallId, content: JSON.stringify(observation) });
      }

      throw new Error(`agent "${agent.name}" 超过 MAX_ITERATIONS=${MAX_ITERATIONS} 仍未给出最终回答`);
    } catch (err) {
      await this.trace.fail(run, err);
      throw err;
    }
  }

  /** 把本轮 user / assistant 追加进 checkpoint，截断到窗口上限后落盘（只存 turns，不存 steps） */
  private async commitTurn(checkpoint: ThreadCheckpoint, input: string, output: string): Promise<void> {
    const appended = this.thread.appendTurn(checkpoint, input, output);
    await this.checkpoint.save({ ...appended, messages: this.thread.truncate(appended.messages) });
  }

  /** 合并 agent.skills + agent.tools 为 OpenAI tools schema；引用未注册的名字直接报错 */
  private buildToolSchema(agent: ResolvedAgent): LlmToolDeclaration[] {
    const skillDecls = new Map(this.skills.toToolsPayload().map(decl => [decl.function.name, decl]));
    const decls: LlmToolDeclaration[] = [];
    const seen = new Set<string>();

    const push = (name: string, decl: LlmToolDeclaration | undefined, source: string): void => {
      if (!decl) {
        throw new Error(`agent "${agent.name}" 引用了未注册的 ${source}: ${name}`);
      }
      if (seen.has(name)) {
        throw new Error(`agent "${agent.name}" 中 tool/skill 名重复: ${name}`);
      }
      seen.add(name);
      decls.push(decl);
    };

    for (const name of agent.skills) {
      push(name, skillDecls.get(name), 'skill');
    }
    for (const name of agent.tools) {
      const tool = this.tools.get(name);
      push(
        name,
        tool && {
          type: 'function',
          function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
        },
        'tool',
      );
    }
    return decls;
  }

  private toResult(run: TraceRun): RunResult {
    return { runId: run.runId, output: run.output, steps: run.steps, threadId: run.threadId };
  }
}
