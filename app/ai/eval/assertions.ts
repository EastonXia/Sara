import type { RunResult, Step } from '../runtime/runtime.types';

/**
 * 评测断言库。纯函数，零 Nest 依赖：demo 的 node 跑批脚本可直接 require 本文件。
 * 只断言行为轨迹（steps 中出现了什么），不断言 final 字符串全等。
 */

/** 单条用例的断言声明。未填写的项不参与判定。 */
export interface AssertSpec {
  /** steps 中需命中任一名字（见 stepsContain） */
  stepsContain?: string[];
  /** output 非空（去除首尾空白后） */
  outputNotEmpty?: boolean;
  /** steps 中存在 type=guardrail */
  guardrailBlocked?: boolean;
  /** output 包含任一片段 */
  outputContainsAny?: string[];
}

export interface AssertResult {
  pass: boolean;
  reason?: string;
}

/**
 * 任一名字命中即 true。匹配范围：step.name / step.tool / step.skill 全等，
 * 或 JSON.stringify(step) 包含该名字（覆盖 tool / skill 名出现在 input、output 中的情况）。
 */
export function stepsContain(steps: Step[], names: string[]): boolean {
  return names.some(name => steps.some(step => stepMatches(step, name)));
}

export function outputNotEmpty(output: string): boolean {
  return typeof output === 'string' && output.trim().length > 0;
}

/** steps 中存在 type=guardrail，即输入被护栏拦截 */
export function guardrailBlocked(steps: Step[]): boolean {
  return steps.some(step => step.type === 'guardrail');
}

/** output 包含任一非空片段 */
export function outputContainsAny(output: string, needles: string[]): boolean {
  return needles.some(needle => needle.length > 0 && output.includes(needle));
}

/**
 * 按 spec 逐项判定。pass=false 时 reason 列出所有未通过的项，便于跑批报告直接展示。
 */
export function runAssertions(result: RunResult, assertSpec: AssertSpec): AssertResult {
  const failures: string[] = [];

  if (assertSpec.stepsContain !== undefined && !stepsContain(result.steps, assertSpec.stepsContain)) {
    failures.push(`steps 未命中任一名字：${assertSpec.stepsContain.join(' | ')}`);
  }
  if (assertSpec.outputNotEmpty && !outputNotEmpty(result.output)) {
    failures.push('output 为空');
  }
  if (assertSpec.guardrailBlocked !== undefined && guardrailBlocked(result.steps) !== assertSpec.guardrailBlocked) {
    failures.push(assertSpec.guardrailBlocked ? '期望被护栏拦截，但未出现 guardrail step' : '不应被护栏拦截，但出现了 guardrail step');
  }
  if (assertSpec.outputContainsAny !== undefined && !outputContainsAny(result.output, assertSpec.outputContainsAny)) {
    failures.push(`output 未包含任一片段：${assertSpec.outputContainsAny.join(' | ')}`);
  }

  return failures.length === 0 ? { pass: true } : { pass: false, reason: failures.join('；') };
}

function stepMatches(step: Step, name: string): boolean {
  const loose = step as Step & { tool?: unknown; skill?: unknown };
  if (step.name === name || loose.tool === name || loose.skill === name) {
    return true;
  }
  return JSON.stringify(step).includes(name);
}
