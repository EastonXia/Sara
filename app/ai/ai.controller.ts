import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Param, Post, Res } from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { BaseController } from '../common/base/base.controller';
import { ConfigService } from '../config/config.service';
import { AgentScannerService } from './agent/agent-scanner.service';
import { AGENT_GRAPH_EDGES, AGENT_GRAPH_NODES } from './runtime/langgraph/agent.graph';
import { LangGraphOrchestratorService } from './runtime/langgraph/langgraph-orchestrator.service';
import { ToolRegistryService } from './tool/tool-registry.service';
import { TraceService } from './trace/trace.service';

/** 最小 Response 结构（express Response 的子集，避免依赖 @types/express） */
interface SseResponse {
  setHeader(name: string, value: string): unknown;
  flushHeaders(): unknown;
  write(chunk: string): unknown;
  end(): unknown;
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
    private readonly tools: ToolRegistryService,
    private readonly agents: AgentScannerService,
    private readonly orchestrator: LangGraphOrchestratorService,
    private readonly trace: TraceService,
    private readonly config: ConfigService,
  ) {
    super();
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

  /** LangGraph 循环图的节点与边（静态观测，与 runtime 中的图定义一致） */
  @Get('agent/graph')
  getAgentGraph() {
    return this.success({ nodes: AGENT_GRAPH_NODES, edges: AGENT_GRAPH_EDGES });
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
