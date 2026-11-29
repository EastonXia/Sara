/**
 * 护栏规则集，由 demo 通过 ai.guardrail.rules 注入。框架不内置任何词表。
 * - blockedKeywords：子串匹配，忽略大小写
 * - blockedPatterns：正则源字符串，忽略大小写编译
 */
export interface GuardrailRuleSet {
  blockedKeywords?: string[];
  blockedPatterns?: string[];
}

/** 护栏校验结果。safe=false 时 reason 说明命中的规则，会写入 Trace 的 guardrail step。 */
export interface GuardrailCheckResult {
  safe: boolean;
  reason?: string;
}
