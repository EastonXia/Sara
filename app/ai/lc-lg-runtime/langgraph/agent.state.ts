import type { BaseMessage } from '@langchain/core/messages';
import { Annotation } from '@langchain/langgraph';
import type { ExecOutcome } from '../../runtime/executor.service';
import type { Step } from '../../runtime/runtime.types';

/** LangGraph 图中的节点名。每个节点写入的 step 都带 node 字段，用于观测 */
export type GraphNodeName = 'plan' | 'execute' | 'observe';

/** 图内记录的 step：在 Step 上增加 node（必填）与 planner（仅 plan 节点，标明规划器来源） */
export type GraphStep = Step & { node: GraphNodeName; planner?: 'langchain' };

/** plan 决定调用、等待 execute 执行的工具调用 */
export interface PendingCall {
  toolCallId: string;
  name: string;
  input: unknown;
  error?: string;
}

/** execute 完成后、等待 observe 回填的执行结果 */
export interface ExecutedCall {
  toolCallId: string;
  outcome: ExecOutcome;
}

/**
 * 图状态。null 表示「无值」（不用 undefined，避免部分版本忽略 undefined 更新）。
 * - messages：只在本次 run 内累积，reducer 为追加
 * - iteration：已完成的 plan→execute→observe 轮数，由 observe 递增，是循环刹车的依据
 * - output：plan 给出最终回答时写入；仍为 null 说明循环耗尽
 */
export const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
  iteration: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  pending: Annotation<PendingCall | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  executed: Annotation<ExecutedCall | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  output: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
});

export type AgentStateType = typeof AgentState.State;
