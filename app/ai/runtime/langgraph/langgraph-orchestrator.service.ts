import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../../config/config.service';
import { AgentScannerService } from '../../agent/agent-scanner.service';
import { GuardrailService } from '../../guardrail/guardrail.service';
import { CheckpointService } from '../../memory/checkpoint.service';
import { ThreadService } from '../../memory/thread.service';
import { SkillScannerService } from '../../skill/skill-scanner.service';
import type { ThreadCheckpoint } from '../../store/store.interface';
import { TraceService } from '../../trace/trace.service';
import type { RunResult, Step } from '../../contracts';
import { ExecutorService } from '../../tool/executor.service';
import { ToolRegistryService } from '../../tool/tool-registry.service';
import { buildAgentTools } from '../langchain/skill-tool.adapter';
import { LangChainPlannerService, toBaseMessages } from '../langchain/langchain-planner.service';
import { resolveMaxIterations } from '../internal/load-runtime-config';
import { buildAgentGraph } from './agent.graph';
import type { GraphStep } from './agent.state';

/** run 过程中的旁路回调（流式端点用于逐步推送 step），不影响决策 */
export interface RunHooks {
  onStep?(step: Step): void;
}

/** 输入被护栏拦截时返回给用户的固定文案（不进入模型，不写入会话记忆） */
export const GUARDRAIL_REFUSAL = '抱歉，该请求包含不允许的内容，已被安全策略拦截。';

/**
 * HTTP 生产路径的编排器（LangGraph 实现）。对外签名与 runtime/OrchestratorService 一致：
 * run(agent, input, hooks, threadId?) → { runId, output, steps, threadId }。
 *
 * 入口：guardrail.check(input)，不安全则直接写 guardrail step 并结束（与 T5 同位置）。
 * 安全则调用编译后的图：plan → execute → observe → plan …，循环刹车为 state.iteration（上限来自 ai.runtime.maxIterations）。
 * 每个图节点写入的 step 带 node 字段；plan 步带 planner=langchain。
 */
@Injectable()
export class LangGraphOrchestratorService {
  constructor(
    private readonly config: ConfigService,
    private readonly agents: AgentScannerService,
    private readonly skills: SkillScannerService,
    private readonly tools: ToolRegistryService,
    private readonly planner: LangChainPlannerService,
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
    const agentTools = buildAgentTools(agent, this.skills, this.tools);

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
    const record = (step: GraphStep): void => {
      this.trace.addStep(run, step);
      hooks.onStep?.(step);
    };

    const maxIterations = resolveMaxIterations(this.config);
    const initialMessages = toBaseMessages([
      { role: 'system', content: agent.prompt },
      ...contextMessages,
      { role: 'user', content: input },
    ]);

    try {
      const graph = buildAgentGraph({
        planner: this.planner,
        executor: this.executor,
        agent,
        tools: agentTools,
        maxIterations,
        record,
      });
      // recursionLimit 只是兜底安全网（按节点访问计数，每轮 3 个节点）；真正的刹车是 state.iteration
      const state = await graph.invoke(
        { messages: initialMessages },
        { recursionLimit: maxIterations * 3 + 2 },
      );

      if (state.output === null) {
        throw new Error(`agent "${agent.name}" 超过 maxIterations=${maxIterations} 仍未给出最终回答`);
      }
      await this.commitTurn(checkpoint, input, state.output);
      await this.trace.finish(run, state.output);
      return this.toResult(run);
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

  private toResult(run: { runId: string; output: string; steps: Step[]; threadId: string }): RunResult {
    return { runId: run.runId, output: run.output, steps: run.steps, threadId: run.threadId };
  }
}
