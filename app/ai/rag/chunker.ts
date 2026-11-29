import type { Chunk, Chunker } from './rag.interface';

export interface ChunkOptions {
  /** 每段最大字符数 */
  size: number;
  /** 相邻两段重叠的字符数，必须小于 size */
  overlap: number;
}

/**
 * 框架默认切分：纯函数，按字符滑窗切分，去掉首尾空白，跳过空段。
 * size / overlap 必须由调用方传入（来自 resolveRagOptions），函数体内不写死任何数字。
 */
export function chunk(text: string, options: ChunkOptions): Chunk[] {
  const { size, overlap } = options;
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`chunk.size 必须是正整数：${size}`);
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new Error(`chunk.overlap 必须是 [0, size) 内的整数：${overlap}`);
  }

  const step = size - overlap;
  const chunks: Chunk[] = [];
  for (let start = 0; start < text.length; start += step) {
    const piece = text.slice(start, start + size).trim();
    if (piece.length > 0) {
      chunks.push({ text: piece, index: chunks.length });
    }
    if (start + size >= text.length) {
      break;
    }
  }
  return chunks;
}

/** 框架默认 Chunker：把 chunk() 绑定到固定的切分参数上 */
export class DefaultChunker implements Chunker {
  constructor(private readonly options: ChunkOptions) {}

  chunk(text: string): Chunk[] {
    return chunk(text, this.options);
  }
}
