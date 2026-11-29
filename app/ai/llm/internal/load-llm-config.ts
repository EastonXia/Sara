import { createRequire } from 'module';
import * as path from 'path';
import type { ConfigService } from '../../../config/config.service';
import type { LlmProvider } from '../llm.interface';
import { OpenAiCompatibleProvider } from '../providers/openai-compatible';

/** 占位 apiKey：demo 的 config.default.js 默认值，未在 local/prod 覆盖时视为未配置 */
const PLACEHOLDER_API_KEY = 'xxxx';

/** 动态加载 demo 自写 Provider 模块（路径运行时才知道），用 createRequire，不覆盖全局 require */
const runtimeRequire = createRequire(__filename);

/**
 * 单个 model 的配置。两种写法二选一：
 * - 内置协议：provider + baseURL + model + apiKey
 * - 自定义实现：use 指向编译产物的绝对路径，框架直接加载其导出的 LlmProvider，不校验上面几项
 */
export interface LlmModelConfig {
  provider?: string;
  use?: string;
  baseURL?: string;
  model?: string;
  apiKey?: string;
}

/** ai.llm 配置段 */
export interface LlmConfig {
  default: string;
  models: Record<string, LlmModelConfig>;
}

type ProviderCtor = new (config: LlmModelConfig) => unknown;

/** 读取合并后的 ai.llm（ConfigService 已深合并，这里不做任何二次合并或间接引用） */
export function loadLlmConfig(config: ConfigService): LlmConfig {
  const llm = config.get<{ llm?: LlmConfig }>('ai')?.llm;
  if (!llm) {
    throw new Error('ai.llm 未配置：请在 demo 的 config.default.js 中声明 ai.llm');
  }
  return llm;
}

/**
 * 解析出 Provider 实例。name 缺省时使用 ai.llm.default。
 * - 配了 use：加载自定义模块，见 loadCustomProvider
 * - 否则按 provider 字段走内置协议；缺 apiKey 或仍是占位 'xxxx' 直接抛错，不发请求，错误信息不回显 key。
 */
export function resolveLlmProvider(config: ConfigService, name?: string): LlmProvider {
  const llm = loadLlmConfig(config);
  const modelName = name ?? llm.default;
  const modelConfig = llm.models?.[modelName];
  if (!modelConfig) {
    throw new Error(`ai.llm.models.${modelName} 未配置`);
  }

  if (modelConfig.use) {
    return loadCustomProvider(modelName, modelConfig);
  }

  const { provider, baseURL, model, apiKey } = modelConfig;
  if (!apiKey || apiKey === PLACEHOLDER_API_KEY) {
    throw new Error(`ai.llm.models.${modelName}.apiKey 未配置（仍为占位值），请在 config.local.js 中覆盖为真实 key`);
  }
  if (!baseURL || !model) {
    throw new Error(`ai.llm.models.${modelName} 缺少 baseURL 或 model`);
  }

  switch (provider) {
    case 'openai-compatible':
      return new OpenAiCompatibleProvider({ baseURL, apiKey, model });
    default:
      throw new Error(`ai.llm.models.${modelName}.provider=${provider} 暂不支持`);
  }
}

/**
 * 加载 use 指向的模块，取出其中的 LlmProvider。
 * 有 default 导出时只认 default；否则要求导出里恰好有 1 个实现了 chat / streamChat 的类（以 modelConfig 实例化）或实例对象。
 */
function loadCustomProvider(modelName: string, modelConfig: LlmModelConfig): LlmProvider {
  const file = modelConfig.use as string;
  if (!path.isAbsolute(file)) {
    throw new Error(`ai.llm.models.${modelName}.use 必须是绝对路径：${file}`);
  }

  let raw: unknown;
  try {
    raw = runtimeRequire(file);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`ai.llm.models.${modelName}.use 加载失败：${file}（${reason}）`);
  }

  const exported = raw as Record<string, unknown> | null;
  const pool: unknown[] =
    exported && typeof exported === 'object' && 'default' in exported
      ? [exported.default]
      : typeof raw === 'function'
        ? [raw]
        : Object.values(exported ?? {});

  const candidates = pool.filter(isProviderCandidate);
  if (candidates.length !== 1) {
    throw new Error(
      `ai.llm.models.${modelName}.use 模块需恰好导出 1 个 LlmProvider（类或实例，含 chat / streamChat），实际 ${candidates.length} 个：${file}`,
    );
  }

  const candidate = candidates[0];
  return (typeof candidate === 'function' ? new (candidate as ProviderCtor)(modelConfig) : candidate) as LlmProvider;
}

function isProviderCandidate(value: unknown): boolean {
  if (typeof value === 'function') {
    const proto = (value as { prototype?: Record<string, unknown> }).prototype;
    return typeof proto?.chat === 'function' && typeof proto?.streamChat === 'function';
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return typeof obj.chat === 'function' && typeof obj.streamChat === 'function';
  }
  return false;
}
