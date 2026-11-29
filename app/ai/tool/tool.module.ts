import { Module } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import { RagModule } from '../rag/rag.module';
import { resolveRagOptions } from '../rag/internal/load-rag-config';
import { RetrieverService } from '../rag/retriever.service';
import { createRetrieveTool } from './builtin/retrieve.tool';
import { ToolRegistryService } from './tool-registry.service';

/** 注册内置 retrieve tool 的占位 token（值无意义，仅用于触发 factory provider 的实例化） */
const RETRIEVE_TOOL_REGISTRATION = 'RETRIEVE_TOOL_REGISTRATION';

@Module({
  imports: [RagModule],
  providers: [
    ToolRegistryService,
    {
      provide: RETRIEVE_TOOL_REGISTRATION,
      inject: [ToolRegistryService, RetrieverService, ConfigService],
      useFactory: (registry: ToolRegistryService, retriever: RetrieverService, config: ConfigService): true => {
        registry.register(createRetrieveTool(retriever, resolveRagOptions(config).tool));
        return true;
      },
    },
  ],
  exports: [ToolRegistryService],
})
export class ToolModule {}
