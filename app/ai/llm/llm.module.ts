import { Module } from '@nestjs/common';
import { LlmGateway } from './llm.gateway';

@Module({
  providers: [LlmGateway],
  exports: [LlmGateway],
})
export class LlmModule {}
