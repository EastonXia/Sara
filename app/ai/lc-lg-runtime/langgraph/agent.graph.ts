import { ToolMessage } from '@langchain/core/messages';
import type { StructuredTool } from '@langchain/core/tools';
import { END, START, StateGraph } from '@langchain/langgraph';
import type { ResolvedAgent } from '../../agent/agent.interface';
import { type CallAction, type ExecutorService, toObservation } from '../../runtime/executor.service';
import { SkillToolAdapter } from '../langchain/skill-tool.adapter';
import type { LangChainPlannerService } from '../langchain/langchain-planner.service';
import { AgentState, type AgentStateType, type GraphNodeName, type GraphStep } from './agent.state';

/** 图的节点清单（对外观测用，与 buildAgentGraph 中注册的节点一致） */
export const AGENT_GRAPH_NODES: GraphNodeName[] = ['plan', 'execute', 'observe'];

/** 图的边清单（对外观测用，与 buildAgentGraph 中的边一致） */
export const AGENT_GRAPH_EDGES: Array<{ from: string; to: string; when?: string }> = [
  { from: START, to: 'plan' },
  { from: 'plan', to: 'execute', when: 'pending tool call' },
  { from: 'plan', to: END, when: 'final answer' },
  { from: 'execute', to: 'observe' },
  { from: 'observe', to: 'plan', when: 'iteration < maxIterations' },
  { from: 'observe', to: END, when: 'iteration >= maxIterations' },
];

export interface AgentGraphDeps {
  planner: LangChainPlannerService;
  executor: ExecutorService;
  agent: ResolvedAgent;
  tools: StructuredTool[];
  /** 循环上限，由调用方经 resolveMaxIterations() 解析，此处不写死 */
  maxIterations: number;
  /** 每个节点产出的 step 通过此回调写入 Trace，并同步推给 hooks.onStep */
  record(step: GraphStep): void;
}

/**
 * 构建 agent 循环图：plan → (execute → observe → plan)* → END。
 * 刹车用 state.iteration（每轮 observe 递增），不依赖 LangGraph recursionLimit。
 */
export function buildAgentGraph(deps: AgentGraphDeps) {
  const { planner, executor, agent, tools, maxIterations, record } = deps;

  const plan = async (state: AgentStateType): Promise<Partial<AgentStateType>> => {
    const round = state.iteration + 1;
    const decision = await planner.plan(state.messages, { tools, model: agent.model });

    if (decision.kind === 'finalAnswer') {
      record({ type: 'plan', round, node: 'plan', planner: 'langchain' });
      record({ type: 'final', round, node: 'plan', output: decision.content });
      return { messages: [decision.response], pending: null, output: decision.content };
    }

    const call = decision.toolCalls[0];
    record({
      type: 'plan',
      round,
      node: 'plan',
      planner: 'langchain',
      name: call.name,
      toolCallId: call.id,
      input: call.args,
    });
    return {
      messages: [decision.response],
      pending: { toolCallId: call.id, name: call.name, input: call.args, error: call.error },
    };
  };

  const execute = async (state: AgentStateType): Promise<Partial<AgentStateType>> => {
    const pending = state.pending;
    if (!pending) {
      throw new Error('execute 节点缺少 pending 调用');
    }
    const round = state.iteration + 1;
    const call: CallAction = { kind: 'call', name: pending.name, input: pending.input, error: pending.error };
    // zod 入参校验：仅当参数本身可解析且名字对应本 agent 的 Skill/Tool 适配器时执行；
    // 失败时把错误写入 call.error，由 ExecutorService 既有分支转成 INVALID_ARGUMENTS 回填给模型
    const adapter = tools.find(t => t.name === pending.name);
    if (call.error === undefined && adapter instanceof SkillToolAdapter) {
      const validationError = adapter.validate(pending.input);
      if (validationError !== null) {
        call.error = `参数不符合 inputSchema：${validationError}`;
      }
    }
    const outcome = await executor.execute(call, agent);

    const kind = outcome.kind;
    if (kind !== 'unknown') {
      record({
        type: kind,
        round,
        node: 'execute',
        name: outcome.name,
        toolCallId: pending.toolCallId,
        source: outcome.source,
        input: outcome.input,
        output: outcome.ok ? outcome.data : undefined,
        error: outcome.ok ? undefined : outcome.message,
      });
    }
    return { executed: { toolCallId: pending.toolCallId, outcome }, pending: null };
  };

  const observe = async (state: AgentStateType): Promise<Partial<AgentStateType>> => {
    const executed = state.executed;
    if (!executed) {
      throw new Error('observe 节点缺少 executed 结果');
    }
    const round = state.iteration + 1;
    const { outcome, toolCallId } = executed;
    const observation = toObservation(outcome);

    record({
      type: 'observe',
      round,
      node: 'observe',
      name: outcome.name,
      toolCallId,
      output: observation,
      error: outcome.ok ? undefined : outcome.message,
    });
    return {
      messages: [new ToolMessage({ tool_call_id: toolCallId, content: JSON.stringify(observation) })],
      iteration: round,
      executed: null,
    };
  };

  return new StateGraph(AgentState)
    .addNode('plan', plan)
    .addNode('execute', execute)
    .addNode('observe', observe)
    .addEdge(START, 'plan')
    .addConditionalEdges('plan', (state: AgentStateType) => (state.pending ? 'execute' : END), ['execute', END])
    .addEdge('execute', 'observe')
    .addConditionalEdges(
      'observe',
      (state: AgentStateType) => (state.iteration >= maxIterations ? END : 'plan'),
      ['plan', END],
    )
    .compile();
}
