import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import type { GuardrailCheckResult } from './guardrail.interface';
import { type CompiledGuardrailRules, loadGuardrailRules } from './internal/load-guardrail-config';

/**
 * 输入护栏。规则全部来自 ai.guardrail.rules（demo 注入），框架不 hardcode 词表。
 * 规则在构造时编译一次，之后 check 为纯函数式判断，不持有可变状态。
 */
@Injectable()
export class GuardrailService {
  private readonly rules: CompiledGuardrailRules;

  constructor(config: ConfigService) {
    this.rules = loadGuardrailRules(config);
  }

  check(input: string): GuardrailCheckResult {
    const lowered = input.toLowerCase();

    const keyword = this.rules.keywords.find(word => lowered.includes(word));
    if (keyword !== undefined) {
      return { safe: false, reason: `命中禁用关键词：${keyword}` };
    }

    const pattern = this.rules.patterns.find(({ regex }) => regex.test(input));
    if (pattern !== undefined) {
      return { safe: false, reason: `命中禁用模式：${pattern.source}` };
    }

    return { safe: true };
  }
}
