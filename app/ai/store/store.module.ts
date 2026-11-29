import { Module } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import { resolveMemoryPath } from '../memory/internal/load-memory-config';
import { resolveTraceStorePath, resolveVectorStorePath } from './internal/load-store-config';
import { FileMemoryStore } from './reference/file-memory.store';
import { FileTraceStore } from './reference/file-trace.store';
import { FileVectorStore } from './reference/file-vector.store';
import {
  MEMORY_STORE,
  type MemoryStore,
  TRACE_STORE,
  type TraceStore,
  VECTOR_STORE,
  type VectorStore,
} from './store.interface';

/**
 * Store 装配。TRACE_STORE 绑定 FileTraceStore（路径取自 ai.store.trace），
 * VECTOR_STORE 绑定 FileVectorStore（路径取自 ai.store.vector.path），
 * MEMORY_STORE 绑定 FileMemoryStore（路径取自 ai.store.memory.path）。
 * 换驱动只改此处的 useFactory，业务代码只依赖 token。
 */
@Module({
  providers: [
    {
      provide: TRACE_STORE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): TraceStore => new FileTraceStore(resolveTraceStorePath(config)),
    },
    {
      provide: VECTOR_STORE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): VectorStore => new FileVectorStore(resolveVectorStorePath(config)),
    },
    {
      provide: MEMORY_STORE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): MemoryStore => new FileMemoryStore(resolveMemoryPath(config)),
    },
  ],
  exports: [TRACE_STORE, VECTOR_STORE, MEMORY_STORE],
})
export class StoreModule {}
