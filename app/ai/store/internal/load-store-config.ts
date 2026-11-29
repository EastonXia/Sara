import * as path from 'path';
import type { ConfigService } from '../../../config/config.service';

/** ai.store.trace 未配置时的默认目录（相对 process.cwd()） */
const DEFAULT_TRACE_PATH = '.elpis/trace';

/** ai.store.vector.path 未配置时的默认目录（相对 process.cwd()） */
const DEFAULT_VECTOR_PATH = '.elpis/vector';

interface AiStoreConfig {
  store?: { trace?: unknown; vector?: { path?: unknown; fixturesPath?: unknown } };
}

/**
 * 读取 ai.store.trace 字符串路径（如 './data/trace'），返回绝对路径。
 * 未配置时 fallback 到 .elpis/trace；配置了但不是非空字符串则直接报错。
 */
export function resolveTraceStorePath(config: ConfigService): string {
  const trace = config.get<AiStoreConfig>('ai')?.store?.trace;
  if (trace === undefined) {
    return path.resolve(process.cwd(), DEFAULT_TRACE_PATH);
  }
  if (typeof trace !== 'string' || trace.length === 0) {
    throw new Error('ai.store.trace 必须是非空字符串路径');
  }
  return path.resolve(process.cwd(), trace);
}

/**
 * 读取 ai.store.vector.path（目录），返回绝对路径。未配置时 fallback 到 .elpis/vector。
 * ai.store.vector 为对象：{ path?, fixturesPath? }，fixturesPath 由 rag 模块读取。
 */
export function resolveVectorStorePath(config: ConfigService): string {
  const vector = config.get<AiStoreConfig>('ai')?.store?.vector;
  const dir = vector?.path;
  if (dir === undefined) {
    return path.resolve(process.cwd(), DEFAULT_VECTOR_PATH);
  }
  if (typeof dir !== 'string' || dir.length === 0) {
    throw new Error('ai.store.vector.path 必须是非空字符串路径');
  }
  return path.resolve(process.cwd(), dir);
}
