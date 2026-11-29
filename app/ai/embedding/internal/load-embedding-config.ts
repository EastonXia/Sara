import type { ConfigService } from '../../../config/config.service';
import { loadUseExport } from '../../common/load-use-export';
import type { EmbeddingConfig, EmbeddingModelConfig, EmbeddingProvider } from '../embedding.interface';
import { OpenAiCompatibleEmbeddingProvider } from '../providers/openai-compatible-embedding';

/** 占位 apiKey：demo 的 config.default.js 默认值，未在 local/prod 覆盖时视为未配置 */
const PLACEHOLDER_API_KEY = 'xxxx';

/** 读取合并后的 ai.embedding（ConfigService 已深合并，这里不做任何二次合并） */
export function loadEmbeddingConfig(config: ConfigService): EmbeddingConfig {
  const embedding = config.get<{ embedding?: EmbeddingConfig }>('ai')?.embedding;
  if (!embedding) {
    throw new Error('ai.embedding 未配置：请在 demo 的 config.default.js 中声明 ai.embedding');
  }
  return embedding;
}

/**
 * 解析出 EmbeddingProvider。name 缺省时使用 ai.embedding.default。
 * - 配了 use：加载自定义模块（需导出含 embed 的类或实例）
 * - 否则按 provider 字段走内置协议；缺 apiKey 或仍是占位 'xxxx' 直接抛错，不发请求，错误信息不回显 key。
 */
export function resolveEmbeddingProvider(config: ConfigService, name?: string): EmbeddingProvider {
  const embedding = loadEmbeddingConfig(config);
  const modelName = name ?? embedding.default;
  const modelConfig = embedding.models?.[modelName];
  if (!modelConfig) {
    throw new Error(`ai.embedding.models.${modelName} 未配置`);
  }

  if (modelConfig.use) {
    return loadUseExport<EmbeddingProvider>(`ai.embedding.models.${modelName}`, modelConfig.use, ['embed'], modelConfig);
  }

  const { provider, baseURL, model, apiKey } = modelConfig;
  if (!apiKey || apiKey === PLACEHOLDER_API_KEY) {
    throw new Error(
      `ai.embedding.models.${modelName}.apiKey 未配置（仍为占位值），请在 config.local.js 中覆盖为真实 key`,
    );
  }
  if (!baseURL || !model) {
    throw new Error(`ai.embedding.models.${modelName} 缺少 baseURL 或 model`);
  }

  switch (provider) {
    case 'openai-compatible':
      return new OpenAiCompatibleEmbeddingProvider({
        baseURL,
        apiKey,
        model,
        batchSize: pickPositiveInt(modelConfig, 'batchSize'),
        maxRetries: pickNonNegativeInt(modelConfig, 'maxRetries'),
      });
    default:
      throw new Error(`ai.embedding.models.${modelName}.provider=${provider} 暂不支持`);
  }
}

function pickPositiveInt(modelConfig: EmbeddingModelConfig, key: 'batchSize'): number | undefined {
  const value = modelConfig[key];
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`ai.embedding.models.*.${key} 必须是正整数`);
  }
  return value;
}

function pickNonNegativeInt(modelConfig: EmbeddingModelConfig, key: 'maxRetries'): number | undefined {
  const value = modelConfig[key];
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`ai.embedding.models.*.${key} 必须是非负整数`);
  }
  return value;
}
