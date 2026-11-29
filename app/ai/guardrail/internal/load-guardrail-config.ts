import type { ConfigService } from '../../../config/config.service';
import type { GuardrailRuleSet } from '../guardrail.interface';

interface AiGuardrailConfig {
  guardrail?: { rules?: unknown };
}

/** 编译后的规则：keywords 已小写化，patterns 为已编译的正则 */
export interface CompiledGuardrailRules {
  keywords: string[];
  patterns: { source: string; regex: RegExp }[];
}

/**
 * 读取 ai.guardrail.rules（由 demo 注入）。未配置时视为空规则集，不做任何拦截。
 * 配置了但结构非法（非字符串数组、正则编译失败）直接报错，启动即暴露。
 */
export function loadGuardrailRules(config: ConfigService): CompiledGuardrailRules {
  const raw = config.get<AiGuardrailConfig>('ai')?.guardrail?.rules;
  if (raw === undefined || raw === null) {
    return { keywords: [], patterns: [] };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('ai.guardrail.rules 必须是对象 { blockedKeywords?, blockedPatterns? }');
  }
  const rules = raw as GuardrailRuleSet;

  const keywords = readStringArray('blockedKeywords', rules.blockedKeywords).map(word => word.toLowerCase());
  const patterns = readStringArray('blockedPatterns', rules.blockedPatterns).map(source => {
    try {
      return { source, regex: new RegExp(source, 'i') };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`ai.guardrail.rules.blockedPatterns 含非法正则 "${source}"：${reason}`);
    }
  });

  return { keywords, patterns };
}

function readStringArray(field: string, value: unknown): string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || item.length === 0)) {
    throw new Error(`ai.guardrail.rules.${field} 必须是非空字符串数组`);
  }
  return value as string[];
}
