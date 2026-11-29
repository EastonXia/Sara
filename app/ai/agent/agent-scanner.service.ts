import { Injectable, OnModuleInit } from '@nestjs/common';
import * as glob from 'glob';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, resolve } from 'path';
import type { AgentDefinition, ResolvedAgent } from './agent.interface';

/** Agent 产物扫描模式（相对 process.cwd()，由 demo 构建产出） */
const AGENT_GLOB = 'dist/agents/**/*.agent.js';

/** 动态加载产物（路径运行时才知道），用 createRequire，不覆盖全局 require */
const runtimeRequire = createRequire(__filename);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function isAgentDefinition(value: unknown): value is AgentDefinition {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    isStringArray(value.skills) &&
    isStringArray(value.tools) &&
    (value.prompt === undefined || typeof value.prompt === 'string') &&
    (value.promptFile === undefined || typeof value.promptFile === 'string') &&
    (value.model === undefined || typeof value.model === 'string')
  );
}

/**
 * 扫描 dist/agents/**\/*.agent.js 注册 Agent。纯声明，不含执行逻辑。
 * 每个产物必须 default export 一个 AgentDefinition；校验失败、name 重复、
 * prompt 与 promptFile 同时存在、promptFile 读取失败，均直接启动失败。
 */
@Injectable()
export class AgentScannerService implements OnModuleInit {
  private readonly agents = new Map<string, ResolvedAgent>();

  onModuleInit(): void {
    const files = glob.sync(`${process.cwd()}/${AGENT_GLOB}`);
    for (const file of files) {
      this.register(file);
    }

    const names = this.listNames().join(', ') || '(none)';
    // eslint-disable-next-line no-console
    console.log(`[agent] registered ${this.agents.size} agent(s): ${names}`);
  }

  get(name: string): ResolvedAgent | undefined {
    return this.agents.get(name);
  }

  list(): ResolvedAgent[] {
    return [...this.agents.values()];
  }

  listNames(): string[] {
    return [...this.agents.keys()];
  }

  private register(file: string): void {
    const mod = runtimeRequire(file) as { default?: unknown };
    const def = mod.default;

    if (!isAgentDefinition(def)) {
      throw new Error(`[agent] invalid default export in ${file}: need name / skills / tools (string[])`);
    }
    if (this.agents.has(def.name)) {
      throw new Error(`[agent] duplicate agent name "${def.name}" in ${file}`);
    }

    this.agents.set(def.name, { ...def, prompt: this.resolvePrompt(def, file) });
  }

  private resolvePrompt(def: AgentDefinition, file: string): string {
    if (def.prompt !== undefined && def.promptFile !== undefined) {
      throw new Error(`[agent] "${def.name}" in ${file}: prompt and promptFile are mutually exclusive`);
    }
    if (def.promptFile === undefined) {
      return def.prompt ?? '';
    }

    const promptPath = resolve(dirname(file), def.promptFile);
    try {
      return readFileSync(promptPath, 'utf8');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`[agent] "${def.name}" cannot read promptFile ${promptPath}: ${message}`);
    }
  }
}
