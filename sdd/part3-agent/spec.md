# Part3 spec · Agent Runtime Harness

> 需求分析。先走完 spec → plan → tasks，再进入 implement（开头钉三件套）。本文件在 **elpis** 仓库。

## 目标

在已有 Vite + Nest 之上，给 elpis 加一层可上线的 Agent Runtime Harness：LLM、Skill、Tool、MCP、Agent、RAG、记忆、Guardrail、Trace、Eval 都以框架能力提供，业务与模型选型由 demo 声明。

## 稳定面（合同）

- `serverStart()` / `frontendBuild()` 签名与行为不变
- `POST /api/ai/agent/run` 返回 `{ runId, output, steps }`，字段名锁死
- 流式端点（如 `/api/ai/agent/run/stream`）的 `done` 事件与 JSON 端点同构：同样的 `runId`、`output`、`steps`
- `/api/ai/*` 走登录 + 验签，不进白名单
- 前端全部在 `elpis-demo`，页面走已有的 `custom` 扩展位；框架不新增 `moduleType`

## 禁止

- demo 里自写 `runAgent()`（编排只能走框架 Orchestrator）
- 把「查项目」这类业务写进框架（业务 Skill 只存在于 demo）
- 为 Chat 另起 `index.html` 或独立前端工程
- 改 `runId` / `output` / `steps` 字段名
- 为演示关掉鉴权

## 验收（Part 结束）

- T1–T13 每条完成标准均可复现（见 tasks.md）
- T14 walkthrough 覆盖：流式 / MCP / RAG / 记忆 / Guardrail / Trace / Eval / 多 Agent
- 无状态验收：框架进程重启后，Trace、记忆、向量索引仍可从 Store 恢复；框架内无模块级可变状态作为事实来源
- 合同字段在全部 T 中未出现改名、删除、类型变化
