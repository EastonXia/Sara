import { Injectable, OnModuleInit } from '@nestjs/common';
import * as glob from 'glob';
import { createRequire } from 'module';
import type { SkillDefinition } from './skill.interface';

/** Skill 产物扫描模式（相对 process.cwd()，由 demo 构建产出） */
const SKILL_GLOB = 'dist/skills/**/*.skill.js';

/** 动态加载产物（路径运行时才知道），用 createRequire，不覆盖全局 require */
const runtimeRequire = createRequire(__filename);

/** OpenAI function calling 的 tools 数组元素形状（execute 不进入） */
export interface ToolDeclaration {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 扫描 dist/skills/**\/*.skill.js 注册 Skill。
 * 每个产物必须 default export 一个 SkillDefinition；校验失败或 name 重复直接启动失败。
 */
@Injectable()
export class SkillScannerService implements OnModuleInit {
  private readonly skills = new Map<string, SkillDefinition>();

  onModuleInit(): void {
    const files = glob.sync(`${process.cwd()}/${SKILL_GLOB}`);
    for (const file of files) {
      this.register(file);
    }

    const names = [...this.skills.keys()].join(', ') || '(none)';
    // eslint-disable-next-line no-console
    console.log(`[skill] registered ${this.skills.size} skill(s): ${names}`);
  }

  get(name: string): SkillDefinition | undefined {
    return this.skills.get(name);
  }

  toToolsPayload(): ToolDeclaration[] {
    return [...this.skills.values()].map(skill => ({
      type: 'function',
      function: {
        name: skill.name,
        description: skill.description,
        parameters: skill.inputSchema,
      },
    }));
  }

  private register(file: string): void {
    const mod = runtimeRequire(file) as { default?: unknown };
    const skill = mod.default;

    if (!this.isSkillDefinition(skill)) {
      throw new Error(`[skill] invalid default export in ${file}: need name / description / inputSchema / execute`);
    }
    if (this.skills.has(skill.name)) {
      throw new Error(`[skill] duplicate skill name "${skill.name}" in ${file}`);
    }
    this.skills.set(skill.name, skill);
  }

  private isSkillDefinition(value: unknown): value is SkillDefinition {
    return (
      isRecord(value) &&
      typeof value.name === 'string' &&
      value.name.length > 0 &&
      typeof value.description === 'string' &&
      isRecord(value.inputSchema) &&
      typeof value.execute === 'function'
    );
  }
}
