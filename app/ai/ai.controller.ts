import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Param, Post, Res } from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import * as path from 'path';
import { BaseController } from '../common/base/base.controller';
import { ConfigService } from '../config/config.service';
import { AgentScannerService } from './agent/agent-scanner.service';
import { AGENT_GRAPH_EDGES, AGENT_GRAPH_NODES } from './lc-lg-runtime/langgraph/agent.graph';
import { LangGraphOrchestratorService } from './lc-lg-runtime/langgraph/langgraph-orchestrator.service';
import { LlmGateway } from './llm/llm.gateway';
import type { LlmMessage } from './llm/llm.interface';
import { resolveRagFixturesPath } from './rag/internal/load-rag-config';
import { RetrieverService } from './rag/retriever.service';
import { SkillScannerService } from './skill/skill-scanner.service';
import { ToolRegistryService } from './tool/tool-registry.service';
import { TraceService } from './trace/trace.service';

/** 最小 Response 结构（express Response 的子集，避免依赖 @types/express） */
interface SseResponse {
  setHeader(name: string, value: string): unknown;
  flushHeaders(): unknown;
  write(chunk: string): unknown;
  end(): unknown;
}

/** T2 最小请求体：单轮用户输入 */
export class ChatDto {
  @IsString()
  @IsNotEmpty()
  message!: string;
}

/** RAG 灌库请求体：path 可选，缺省取 ai.store.vector.fixturesPath（见 resolveRagFixturesPath） */
export class RagIngestDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  path?: string;
}

/** Agent run 请求体：指定 agent 名与单轮用户输入 */
export class AgentRunDto {
  @IsString()
  @IsNotEmpty()
  agent!: string;

  @IsString()
  @IsNotEmpty()
  input!: string;

  /** 会话 id：缺省新建；有则沿用该 Thread 的历史 */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  threadId?: string;
}

/**
 * /api/ai/* 入口。鉴权沿用全局 ApiSignGuard，不加入白名单。
 *
 * agent/run 的 JSON 与 agent/run/stream 的 done 事件同构：data 为 { runId, output, steps }。
 * 字段名为合同，不可改。
 */
@Controller('api/ai')
export class AiController extends BaseController {
  constructor(
    private readonly llm: LlmGateway,
    private readonly skills: SkillScannerService,
    private readonly tools: ToolRegistryService,
    private readonly agents: AgentScannerService,
    private readonly orchestrator: LangGraphOrchestratorService,
    private readonly trace: TraceService,
    private readonly config: ConfigService,
    private readonly retriever: RetrieverService,
  ) {
    super();
  }

  /**
   * 灌库：扫描目录下的 *.md / *.txt，切分、向量化后写入向量索引。
   * body.path 可选（相对 process.cwd() 或绝对路径）；缺省用 resolveRagFixturesPath()。
   */
  @Post('rag/ingest')
  @HttpCode(200)
  async ragIngest(@Body() body: RagIngestDto) {
    const dir = body.path ? path.resolve(process.cwd(), body.path) : resolveRagFixturesPath(this.config);
    const result = await this.retriever.ingestFromDirectory(dir);
    return this.success(result);
  }

  /** 运行 Agent：经 Orchestrator 完成多轮 plan / execute，返回 { runId, output, steps } */
  @Post('agent/run')
  @HttpCode(200)
  async runAgent(@Body() body: AgentRunDto) {
    this.assertAgent(body.agent);
    const result = await this.orchestrator.run(body.agent, body.input, {}, body.threadId);
    return this.success(result);
  }

  /**
   * 流式运行 Agent。事件：
   * - step：每个 trace step 产生时推送
   * - delta：最终回答（当前为一次性整段，逐字流式留待后续）
   * - done：与 agent/run 的 data 同构 { runId, output, steps }
   * - error：运行失败 { message }
   */
  @Post('agent/run/stream')
  @HttpCode(200)
  async runAgentStream(@Body() body: AgentRunDto, @Res() res: SseResponse): Promise<void> {
    this.assertAgent(body.agent);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const send = (event: string, data: unknown): void => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await this.orchestrator.run(
        body.agent,
        body.input,
        { onStep: step => send('step', step) },
        body.threadId,
      );
      send('delta', { delta: result.output });
      send('done', result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      send('error', { message });
    } finally {
      res.end();
    }
  }

  /** 按 runId 回放一次 run 的完整 Trace（来自 Store，不依赖进程内状态） */
  @Get('trace/:runId')
  async getTrace(@Param('runId') runId: string) {
    const run = await this.trace.load(runId);
    if (!run) {
      throw new HttpException(
        { success: false, message: `trace not found: ${runId}`, code: 40401 },
        HttpStatus.OK,
      );
    }
    return this.success(run);
  }

  /** 已注册 Tool 的声明（不含 execute） */
  @Get('tool/list')
  listTools() {
    return this.success(
      this.tools.list().map(({ name, description, inputSchema, source }) => ({
        name,
        description,
        inputSchema,
        source,
      })),
    );
  }

  /** 已注册 Agent 的声明（prompt 已解析） */
  @Get('agent/list')
  listAgents() {
    return this.success(this.agents.list());
  }

  /** LangGraph 循环图的节点与边（静态观测，与 lc-lg-runtime 中的图定义一致） */
  @Get('agent/graph')
  getAgentGraph() {
    return this.success({ nodes: AGENT_GRAPH_NODES, edges: AGENT_GRAPH_EDGES });
  }

  /**
   * 直接调用已注册 Skill。body 原样作为 input；Skill 不存在抛业务码 40401（HTTP 200）。
   */
  @Post('skill/:name/invoke')
  @HttpCode(200)
  async invokeSkill(@Param('name') name: string, @Body() input: unknown) {
    const skill = this.skills.get(name);
    if (!skill) {
      throw new HttpException(
        { success: false, message: `skill not found: ${name}`, code: 40401 },
        HttpStatus.OK,
      );
    }
    const result = await skill.execute(input, {});
    return this.success(result);
  }

  @Post('chat')
  @HttpCode(200)
  async chat(@Body() body: ChatDto) {
    const output = await this.llm.chat(this.toMessages(body));
    return this.success({ output });
  }

  @Post('chat/stream')
  @HttpCode(200)
  async chatStream(@Body() body: ChatDto, @Res() res: SseResponse): Promise<void> {
    // 先取首块再写响应头：上游配置或 HTTP 错误在这里抛出，走统一异常处理
    const iterator = this.llm.chat(this.toMessages(body), { stream: true })[Symbol.asyncIterator]();
    let step = await iterator.next();

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let output = '';
    try {
      while (!step.done) {
        output += step.value;
        res.write(`event: delta\ndata: ${JSON.stringify({ delta: step.value })}\n\n`);
        step = await iterator.next();
      }
      res.write(`event: done\ndata: ${JSON.stringify({ output })}\n\n`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.write(`event: error\ndata: ${JSON.stringify({ message })}\n\n`);
    } finally {
      res.end();
    }
  }

  private toMessages(body: ChatDto): LlmMessage[] {
    return [{ role: 'user', content: body.message }];
  }

  /** agent 不存在时与 skill 一致：业务码 40401，HTTP 200 */
  private assertAgent(name: string): void {
    if (!this.agents.get(name)) {
      throw new HttpException(
        { success: false, message: `agent not found: ${name}`, code: 40401 },
        HttpStatus.OK,
      );
    }
  }
}
