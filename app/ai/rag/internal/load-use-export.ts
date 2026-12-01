import { createRequire } from 'module';
import * as path from 'path';

/** 动态加载 demo 自写实现（路径运行时才知道），用 createRequire，不覆盖全局 require */
const runtimeRequire = createRequire(__filename);

/**
 * 加载配置项 `use` 指向的自定义实现模块（绝对路径），取出其中恰好 1 个满足契约的导出。
 * 有 default 导出时只认 default；否则在所有导出里找唯一一个含 methods 的类或实例。
 * 类以 ctorArg 实例化，实例按原样返回。label 仅用于错误信息。
 */
export function loadUseExport<T>(label: string, file: string, methods: string[], ctorArg: unknown): T {
  if (!path.isAbsolute(file)) {
    throw new Error(`${label}.use 必须是绝对路径：${file}`);
  }

  let raw: unknown;
  try {
    raw = runtimeRequire(file);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`${label}.use 加载失败：${file}（${reason}）`);
  }

  const exported = raw as Record<string, unknown> | null;
  const pool: unknown[] =
    exported && typeof exported === 'object' && 'default' in exported
      ? [exported.default]
      : typeof raw === 'function'
        ? [raw]
        : Object.values(exported ?? {});

  const candidates = pool.filter(value => implementsMethods(value, methods));
  if (candidates.length !== 1) {
    throw new Error(
      `${label}.use 模块需恰好导出 1 个实现 ${methods.join(' / ')} 的类或实例，实际 ${candidates.length} 个：${file}`,
    );
  }

  const candidate = candidates[0];
  return (typeof candidate === 'function' ? new (candidate as new (arg: unknown) => unknown)(ctorArg) : candidate) as T;
}

function implementsMethods(value: unknown, methods: string[]): boolean {
  if (typeof value === 'function') {
    const proto = (value as { prototype?: Record<string, unknown> }).prototype;
    return methods.every(name => typeof proto?.[name] === 'function');
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return methods.every(name => typeof obj[name] === 'function');
  }
  return false;
}
