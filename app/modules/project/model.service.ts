import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import loadModelList = require('../../../model/index');

export interface ModelConfig {
  key: string;
  name?: string;
  desc?: string;
  [field: string]: unknown;
}

/** 菜单项（menu / subMenu / siderConfig.menu 递归同构） */
export interface MenuItem {
  key?: string;
  subMenu?: MenuItem[];
  siderConfig?: { menu?: MenuItem[]; [field: string]: unknown };
  agentConfig?: Record<string, unknown>;
  [field: string]: unknown;
}

export interface ProjectConfig {
  key: string;
  modelKey: string;
  name?: string;
  desc?: string;
  homePage?: string;
  menu?: MenuItem[];
  [field: string]: unknown;
}

export interface ModelItem {
  model: ModelConfig;
  project: Record<string, ProjectConfig>;
}

/** ai 菜单配置：config.agentConfig 以菜单 key 为索引，如 { 'project-assistant-chat': { threadEnabled: true } } */
type AgentConfigOverrides = Record<string, Record<string, unknown>>;

/**
 * 递归遍历菜单树，把 config.agentConfig[menu.key] 浅合并进对应菜单项的 agentConfig。
 * 返回新数组，不修改 model 文件 require 得到的原对象。
 */
function injectAgentConfig(menu: MenuItem[], overrides: AgentConfigOverrides): MenuItem[] {
  return menu.map(item => {
    const next: MenuItem = { ...item };
    const override = item.key !== undefined ? overrides[item.key] : undefined;
    if (override) {
      next.agentConfig = { ...item.agentConfig, ...override };
    }
    if (Array.isArray(item.subMenu)) {
      next.subMenu = injectAgentConfig(item.subMenu, overrides);
    }
    if (item.siderConfig && Array.isArray(item.siderConfig.menu)) {
      next.siderConfig = { ...item.siderConfig, menu: injectAgentConfig(item.siderConfig.menu, overrides) };
    }
    return next;
  });
}

/**
 * 封装 model/index.js 的加载（model/index.js 本身不改）。
 * 1.0 里 model 目录位于 app.baseDir（即 process.cwd()），这里同样以 cwd 为准。
 * agentConfig 由业务 config（config.default.js / config.{local|beta|prod}.js）提供，
 * 启动时按菜单 key 注入到各项目的 menu 中，model 文件不再写 agentConfig。
 */
@Injectable()
export class ModelService {
  private readonly modelList: ModelItem[];

  constructor(config: ConfigService) {
    const overrides = config.get<AgentConfigOverrides>('agentConfig') ?? {};
    this.modelList = (loadModelList({ baseDir: process.cwd() }) as ModelItem[]).map(modelItem => {
      if (!modelItem.project) {
        return modelItem;
      }
      const project: Record<string, ProjectConfig> = {};
      for (const projKey in modelItem.project) {
        const projectConfig = modelItem.project[projKey];
        project[projKey] = Array.isArray(projectConfig.menu)
          ? { ...projectConfig, menu: injectAgentConfig(projectConfig.menu, overrides) }
          : projectConfig;
      }
      return { ...modelItem, project };
    });
  }

  list(): ModelItem[] {
    return this.modelList;
  }
}
