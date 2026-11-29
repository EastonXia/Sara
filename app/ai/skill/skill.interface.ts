/** Skill 运行上下文。字段在 T3 填充。 */
export type SkillContext = Record<string, unknown>;

/**
 * Skill 声明。由目录扫描注册，业务逻辑只存在于 demo。
 */
export interface SkillDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute(input: unknown, ctx: SkillContext): Promise<unknown>;
}
