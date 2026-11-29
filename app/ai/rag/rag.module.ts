import { Module } from '@nestjs/common';
import { EmbeddingModule } from '../embedding/embedding.module';
import { StoreModule } from '../store/store.module';
import { RetrieverService } from './retriever.service';

@Module({
  imports: [EmbeddingModule, StoreModule],
  providers: [RetrieverService],
  exports: [RetrieverService],
})
export class RagModule {}
