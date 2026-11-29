import type { BuiltinToolFactory } from '../tool.interface';
import serviceInvokeTool from './service-invoke.tool';

/** 内置 Tool 清单。加一把内置工具 = 加一个 *.tool.ts + 在此数组加一行 */
export const builtinTools: BuiltinToolFactory[] = [serviceInvokeTool];
