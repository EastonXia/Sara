import * as path from 'path';
import type { ConfigService } from '../../../config/config.service';

/** ai.store.memory.path 未配置时的默认目录（相对 process.cwd()），与 trace / vector 同策略 */
const DEFAULT_MEMORY_PATH = '.elpis/memory';

/** ai.store.memory.maxTurns 缺省值：滑动窗口的消息条数上限（一条 user / 一条 assistant 各算 1） */
const DEFAULT_MAX_TURNS = 20;

interface AiMemoryConfig {
  store?: { memory?: { path?: unknown; maxTurns?: unknown } };
}

/**
 * 读取 ai.store.memory.path（目录），返回绝对路径。未配置时 fallback 到 .elpis/memory。
 * 配置了但不是非空字符串则直接报错。
 */
export function resolveMemoryPath(config: ConfigService): string {
  const dir = config.get<AiMemoryConfig>('ai')?.store?.memory?.path;
  if (dir === undefined) {
    return path.resolve(process.cwd(), DEFAULT_MEMORY_PATH);
  }
  if (typeof dir !== 'string' || dir.length === 0) {
    throw new Error('ai.store.memory.path 必须是非空字符串路径');
  }
  return path.resolve(process.cwd(), dir);
}

/**
 * 读取 ai.store.memory.maxTurns。非数字 / 非整数 / <= 0 一律回落到 20，
 * 禁止「没配就不截断」。
 */
export function resolveMemoryMaxTurns(config: ConfigService): number {
  const value = config.get<AiMemoryConfig>('ai')?.store?.memory?.maxTurns;
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : DEFAULT_MAX_TURNS;
}
