import { Global, Module } from '@nestjs/common';
import { GuardrailService } from './guardrail.service';

/**
 * 护栏装配。标记 @Global：Orchestrator 位于 RuntimeModule，需要直接注入 GuardrailService，
 * 而 ai.module 只导入本模块。
 */
@Global()
@Module({
  providers: [GuardrailService],
  exports: [GuardrailService],
})
export class GuardrailModule {}
