import type { ConfigService } from '../../../config/config.service';

/** ai.runtime.maxIterations 缺省值：单次 run 的最大循环轮数（每轮 = plan + execute + observe） */
const DEFAULT_MAX_ITERATIONS = 5;

interface AiRuntimeConfig {
  runtime?: { maxIterations?: unknown };
}

/**
 * 读取 ai.runtime.maxIterations。非数字 / 非整数 / <= 0 一律回落到 5，禁止「没配就不限」。
 * 本文件只解析循环上限，不含任何 engine 开关。
 */
export function resolveMaxIterations(config: ConfigService): number {
  const value = config.get<AiRuntimeConfig>('ai')?.runtime?.maxIterations;
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : DEFAULT_MAX_ITERATIONS;
}
