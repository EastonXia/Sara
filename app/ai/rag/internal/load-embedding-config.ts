import { OpenAIEmbeddings } from '@langchain/openai';
import type { ConfigService } from '../../../config/config.service';
import type { EmbeddingProvider } from '../../contracts';
import { loadUseExport } from './load-use-export';

/** 占位 apiKey：demo 的 config.default.js 默认值，未在 local/prod 覆盖时视为未配置 */
const PLACEHOLDER_API_KEY = 'xxxx';

/** 每批发送的文本条数缺省值（与原 OpenAI 兼容实现保持一致） */
const DEFAULT_BATCH_SIZE = 16;
/** 单批失败的最大重试次数缺省值 */
const DEFAULT_MAX_RETRIES = 2;

/**
 * 单个 model 的配置。两种写法二选一：
 * - 内置协议：provider + baseURL + model + apiKey + batchSize / maxRetries
 * - 自定义实现：use 指向编译产物的绝对路径，框架加载其导出的 EmbeddingProvider，不校验上面几项
 */
interface EmbeddingModelConfig {
  provider?: string;
  /** 自定义实现：绝对路径，框架加载其导出的 EmbeddingProvider，不校验下面几项 */
  use?: string;
  baseURL?: string;
  model?: string;
  apiKey?: string;
  /** 每批发送的文本条数，缺省 16 */
  batchSize?: number;
  /** 单批失败（网络 / 429 / 5xx）的最大重试次数，缺省 2 */
  maxRetries?: number;
}

/** ai.embedding 配置段 */
interface EmbeddingConfig {
  default: string;
  models: Record<string, EmbeddingModelConfig>;
}

/** 读取合并后的 ai.embedding（ConfigService 已深合并，这里不做任何二次合并） */
function loadEmbeddingConfig(config: ConfigService): EmbeddingConfig {
  const embedding = config.get<{ embedding?: EmbeddingConfig }>('ai')?.embedding;
  if (!embedding) {
    throw new Error('ai.embedding 未配置：请在 demo 的 config.default.js 中声明 ai.embedding');
  }
  return embedding;
}

/**
 * 解析出统一形状的 embedder：{ embed(texts) }。modelName 缺省时使用 ai.embedding.default。
 * - 配了 use：new 它（或取实例），用它的 embed
 * - openai-compatible：OpenAIEmbeddings，embed 转调 embedDocuments。缺 apiKey 或仍是占位 'xxxx' 直接抛错，不发请求。
 */
export function resolveEmbedder(configService: ConfigService, modelName?: string): EmbeddingProvider {
  const embedding = loadEmbeddingConfig(configService);
  const name = modelName ?? embedding.default;
  const modelConfig = embedding.models?.[name];
  if (!modelConfig) {
    throw new Error(`ai.embedding.models.${name} 未配置`);
  }

  if (modelConfig.use) {
    return loadUseExport<EmbeddingProvider>(`ai.embedding.models.${name}`, modelConfig.use, ['embed'], modelConfig);
  }

  const { provider, baseURL, model, apiKey } = modelConfig;
  if (!apiKey || apiKey === PLACEHOLDER_API_KEY) {
    throw new Error(`ai.embedding.models.${name}.apiKey 未配置（仍为占位值），请在 config.local.js 中覆盖为真实 key`);
  }
  if (!baseURL || !model) {
    throw new Error(`ai.embedding.models.${name} 缺少 baseURL 或 model`);
  }

  switch (provider) {
    case 'openai-compatible': {
      const embeddings = new OpenAIEmbeddings({
        model,
        apiKey,
        configuration: { baseURL },
        batchSize: pickPositiveInt(modelConfig, 'batchSize') ?? DEFAULT_BATCH_SIZE,
        maxRetries: pickNonNegativeInt(modelConfig, 'maxRetries') ?? DEFAULT_MAX_RETRIES,
      });
      return { embed: texts => embeddings.embedDocuments(texts) };
    }
    default:
      throw new Error(`ai.embedding.models.${name}.provider=${provider} 暂不支持`);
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
