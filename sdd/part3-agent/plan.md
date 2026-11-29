# Part3 plan · Agent Runtime Harness

> 技术方案。回答：怎么拆层、改哪、对照怎么做。
> 需求见 spec.md，顺序见 tasks.md。

## 分层

| 层 | 职责 |
|----|------|
| llm | `LlmProvider` 接口；OpenAI 兼容 provider；demo 可注册自定义实现 |
| embedding | 向量化接口与实现 |
| store | `Store` 接口：Trace / 记忆 / 向量索引 / Checkpoint 的持久化抽象 |
| skill | Skill 声明与扫描注册 |
| tool | Tool 注册表（内置 Skill、MCP 工具统一成同一形态） |
| mcp | MCP 客户端：读取 demo 声明的 server，把外部工具映射为 Tool |
| agent | Agent 纯声明（名称、提示词、可用工具等），无执行逻辑 |
| runtime | Orchestrator：轮次循环、调用 Skill/Tool、产出 `steps` |
| rag | 切分、检索、出处（`ai.rag.chunk` 等参数由 demo 配置） |
| memory | 会话记忆与 Thread，经 Store 读写 |
| guardrail | 输入/输出校验，命中时在 Trace 中可见 |
| trace | 每次 run 的步骤记录，经 Store 落盘，按 `runId` 回放 |
| eval | 用例运行与 pass/fail 报告；CLI 入口 `npm run eval`，不暴露 HTTP 端点 |

## 三种复用方式

1. **扫描注册**：Skill、Tool、Agent 由目录扫描（`dist/skills/*.js` 等）自动注册，框架不写死清单
2. **接口 + 换实现**：Store、LlmProvider、Embedding、Guardrail 规则等以接口定义，demo 注入实现
3. **纯框架逻辑**：Orchestrator 循环、steps 组装、流式事件同构、鉴权挂载，不依赖任何 demo 业务

## 无状态原则

- 框架不持有任何「事实来源」状态：Trace、记忆、向量索引、Checkpoint 一律走 `Store` 接口
- 存储实现与路径（文件目录、数据库连接等）由 demo 通过 `config.default.js` 注入
- 进程内缓存仅作加速，丢失后必须能从 Store 重建

## 模型接入

- 不逐家写 Provider：一份 **OpenAI 兼容** provider 覆盖大部分厂商
- 选型走 demo 的 `config.default.js` → `ai.llm`，例如 `ai.llm.default` 一行切换厂商
- 框架没有覆盖的模型，由 demo 实现 `LlmProvider` 并注册进框架，框架代码不改

## 数据流

```mermaid
flowchart LR
  UI[elpis-demo 页面<br/>custom 扩展位] -->|POST /api/ai/agent/run<br/>GET stream| AUTH[登录 + 验签]
  AUTH --> RT[runtime · Orchestrator]
  RT --> AG[agent 声明]
  RT --> GR[guardrail]
  RT --> MEM[memory]
  RT --> RAG[rag]
  RT --> TL[tool 注册表]
  TL --> SK[skill 扫描结果]
  TL --> MCP[mcp 客户端]
  RT --> LLM[llm · OpenAI 兼容 / demo 注册]
  RT --> TR[trace]
  MEM --> ST[(Store 接口)]
  RAG --> ST
  TR --> ST
  RT -->|runId, output, steps| UI
```

## 改哪 / 不改哪

| 改 | 不改 |
|----|------|
| `elpis` 框架：`app/ai` 分层目录与接口 | `serverStart()` / `frontendBuild()` 签名 |
| `elpis-demo`：`config.default.js` → `ai`、Skill、MCP 声明、fixture、custom 页面 | 合同字段 `runId` / `output` / `steps` |
| `elpis-demo` 的 Chat 与 Trace 页（走 custom 扩展位） | 框架 `moduleType` 列表 |
| 框架的 `eval` CLI、测试用例 | 白名单（`/api/ai/*` 不加入） |

## 对照

- **合同对照**：每个 T 完成后，对照 spec 稳定面检查 HTTP 响应字段与鉴权行为
- **无状态对照**：T10、T14 时重启服务，比对同一 `threadId` / `runId` 的上下文与回放结果
- **框架零改动对照**：T7、T12 完成前后比对 `elpis` 仓库 diff，应仅出现 demo 与新增 provider/接口实现
- **扩展对照**：T2、T8、T9 分别验证「demo 注册 Provider」「demo 声明 MCP server」「改 chunk 一行重灌」三条路径，不改框架源码

## 风险

- OpenAI 兼容端点的细节差异（流式分片、tool_call 字段）：以 demo 的 Provider 覆写兜底，不在框架内加厂商分支
- MCP 外部进程生命周期：由 mcp 层统一管理启停，失败需在 Trace 中可见
- Eval 与 Chat 共用报告：报告格式必须单一来源，避免 eval 页与 CLI 结果不一致
