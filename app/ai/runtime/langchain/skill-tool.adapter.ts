import { StructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ResolvedAgent } from '../../agent/agent.interface';
import type { SkillScannerService } from '../../skill/skill-scanner.service';
import type { ToolRegistryService } from '../../tool/tool-registry.service';

/** 适配所需的最小声明：Skill 与 Tool（含 MCP）共有的字段 */
export interface AdaptableDeclaration {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * Skill / Tool（含 MCP）→ LangChain StructuredTool。
 * 框架声明的 inputSchema 是 JSON Schema：一份给模型作为 tools 参数（原样透传），
 * 另一份由 zod 的 fromJSONSchema 编译为校验器，供 validate() 在执行前校验入参。
 * _call 通过 dispatch 回调转调 SkillScanner / ToolRegistry，适配器本身不持有 execute 引用。
 */
export class SkillToolAdapter extends StructuredTool {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  private readonly inputValidator: z.ZodType;

  constructor(
    declaration: AdaptableDeclaration,
    private readonly dispatch: (input: unknown) => Promise<unknown>,
  ) {
    super();
    this.name = declaration.name;
    this.description = declaration.description;
    this.schema = declaration.inputSchema;
    // 声明不合法（zod 无法编译）时在构建 agent 工具时就报错，而不是等到模型调用
    try {
      this.inputValidator = z.fromJSONSchema(declaration.inputSchema);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`tool/skill "${declaration.name}" 的 inputSchema 无法编译为校验器：${reason}`);
    }
  }

  /** 按 inputSchema 校验入参。通过返回 null，不通过返回可读的错误描述（交由 ExecutorService 以 INVALID_ARGUMENTS 回填） */
  validate(input: unknown): string | null {
    const result = this.inputValidator.safeParse(input);
    if (result.success) {
      return null;
    }
    return result.error.issues
      .map(issue => `${issue.path.length > 0 ? issue.path.join('.') : 'input'}: ${issue.message}`)
      .join('; ');
  }

  protected async _call(arg: unknown): Promise<string> {
    const data = await this.dispatch(arg);
    return JSON.stringify(data ?? null);
  }
}

/**
 * 按 agent 声明的 skills + tools 生成 StructuredTool 列表。
 * 引用未注册的名字、或 skill/tool 名重复直接报错（与 T5 buildToolSchema 语义一致）。
 * 执行时按名字在 Scanner / Registry 中查找，避免缓存 execute 引用。
 */
export function buildAgentTools(
  agent: ResolvedAgent,
  skills: SkillScannerService,
  tools: ToolRegistryService,
): SkillToolAdapter[] {
  const adapters: SkillToolAdapter[] = [];
  const seen = new Set<string>();

  const add = (adapter: SkillToolAdapter): void => {
    if (seen.has(adapter.name)) {
      throw new Error(`agent "${agent.name}" 中 tool/skill 名重复: ${adapter.name}`);
    }
    seen.add(adapter.name);
    adapters.push(adapter);
  };

  for (const name of agent.skills) {
    const skill = skills.get(name);
    if (!skill) {
      throw new Error(`agent "${agent.name}" 引用了未注册的 skill: ${name}`);
    }
    add(
      new SkillToolAdapter(skill, async input => {
        const current = skills.get(name);
        if (!current) {
          throw new Error(`skill not found: ${name}`);
        }
        return current.execute(input, {});
      }),
    );
  }

  for (const name of agent.tools) {
    const tool = tools.get(name);
    if (!tool) {
      throw new Error(`agent "${agent.name}" 引用了未注册的 tool: ${name}`);
    }
    add(
      new SkillToolAdapter(tool, async input => {
        const current = tools.get(name);
        if (!current) {
          throw new Error(`tool not found: ${name}`);
        }
        return current.execute(input);
      }),
    );
  }

  return adapters;
}
