import type { RetrieverService } from '../../rag/retriever.service';
import type { ToolDefinition } from '../tool.interface';

/**
 * 构造内置 retrieve tool。name / description 来自 ai.rag.tool（已与默认值合并）。
 * inputSchema 只暴露 query；topK 由配置决定，不开给模型。
 * 输出 { hits: [{ id, docId, text, score, meta? }] }。
 */
export function createRetrieveTool(
  retriever: RetrieverService,
  tool: { name: string; description: string },
): ToolDefinition {
  return {
    name: tool.name,
    description: tool.description,
    source: 'builtin',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索问题，用自然语言描述要查找的内容' },
      },
      required: ['query'],
    },
    async execute(input: unknown): Promise<unknown> {
      const query = readQuery(input);
      const hits = await retriever.retrieve(query);
      return { hits };
    },
  };
}

function readQuery(input: unknown): string {
  if (
    typeof input !== 'object' ||
    input === null ||
    typeof (input as { query?: unknown }).query !== 'string' ||
    (input as { query: string }).query.trim().length === 0
  ) {
    throw new Error('retrieve: need { query: string }');
  }
  return (input as { query: string }).query;
}
