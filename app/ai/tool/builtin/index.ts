import { ConfigService } from '../../../config/config.service';
import { resolveRagOptions } from '../../rag/internal/load-rag-config';
import { RetrieverService } from '../../rag/retriever.service';
import type { BuiltinToolFactory } from '../tool.interface';
import { createRetrieveTool } from './retrieve.tool';

/** 内置 retrieve tool 的工厂：依赖从 moduleRef 取，name / description 来自 ai.rag.tool */
const retrieveToolFactory: BuiltinToolFactory = ({ moduleRef }) =>
  createRetrieveTool(
    moduleRef.get(RetrieverService, { strict: false }),
    resolveRagOptions(moduleRef.get(ConfigService, { strict: false })).tool,
  );

/** 内置 Tool 清单。加一把内置工具 = 加一个 *.tool.ts + 在此数组加一行 */
export const builtinTools: BuiltinToolFactory[] = [retrieveToolFactory];
