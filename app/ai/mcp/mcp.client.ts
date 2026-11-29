import { spawn, type ChildProcess } from 'child_process';
import type { McpServerConfig, McpToolDescriptor } from './mcp.types';

/** MCP 协议版本（initialize 的 params.protocolVersion） */
const PROTOCOL_VERSION = '2025-03-26';

/** 未配置 timeoutMs 时的单次请求超时 */
const DEFAULT_TIMEOUT_MS = 30000;

const CLIENT_INFO = { name: 'elpis-ai', version: '1.0.0' };

/** JSON-RPC 2.0 消息（请求 / 通知 / 响应共用一个形状） */
interface JsonRpcMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface ToolsListResult {
  tools?: McpToolDescriptor[];
  nextCursor?: string;
}

interface CallToolResult {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

/**
 * 传输层：只负责把一条 JSON-RPC 消息送出去，并把收到的消息交给 onMessage。
 * 请求与响应的对应、超时、握手全部在 McpClient 中统一处理，不因传输不同而分叉。
 */
interface McpTransport {
  send(message: JsonRpcMessage): Promise<void>;
  close(): Promise<void>;
}

type MessageHandler = (message: JsonRpcMessage) => void;

interface PendingRequest {
  resolve(value: unknown): void;
  reject(err: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isResponseTo(message: JsonRpcMessage, id: number | string): boolean {
  return message.id === id && (message.result !== undefined || message.error !== undefined);
}

/** stdio 传输：spawn 子进程，换行分隔的 JSON-RPC（一行一条），stdout 只承载协议，stderr 只打日志 */
class StdioTransport implements McpTransport {
  private readonly child: ChildProcess;
  private buffer = '';
  private exited = false;

  constructor(
    private readonly server: McpServerConfig,
    private readonly onMessage: MessageHandler,
    private readonly onClosed: (err: Error) => void,
  ) {
    this.child = spawn(server.command as string, server.args ?? [], {
      cwd: server.cwd ?? process.cwd(),
      env: { ...process.env, ...server.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.child.stdout?.setEncoding('utf8');
    this.child.stdout?.on('data', (chunk: string) => this.onData(chunk));

    this.child.stderr?.setEncoding('utf8');
    this.child.stderr?.on('data', (chunk: string) => {
      for (const line of chunk.split('\n')) {
        if (line.trim()) {
          // eslint-disable-next-line no-console
          console.log(`[mcp:${this.server.name}] stderr ${line}`);
        }
      }
    });

    this.child.stdin?.on('error', err => this.markExited(`stdin 错误：${err.message}`));
    this.child.on('error', err => this.markExited(`启动失败：${err.message}`));
    this.child.on('exit', (code, signal) => this.markExited(`子进程退出 code=${code} signal=${signal}`));
  }

  send(message: JsonRpcMessage): Promise<void> {
    const stdin = this.child.stdin;
    if (this.exited || !stdin) {
      return Promise.reject(new Error('子进程已退出，无法发送'));
    }
    return new Promise((resolve, reject) => {
      stdin.write(`${JSON.stringify(message)}\n`, err => (err ? reject(err) : resolve()));
    });
  }

  async close(): Promise<void> {
    if (!this.exited) {
      this.child.kill();
    }
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let index = this.buffer.indexOf('\n');
    while (index >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (line) {
        this.deliverLine(line);
      }
      index = this.buffer.indexOf('\n');
    }
  }

  private deliverLine(line: string): void {
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(line) as JsonRpcMessage;
    } catch {
      // eslint-disable-next-line no-console
      console.log(`[mcp:${this.server.name}] stdout 非 JSON 行已忽略：${line.slice(0, 200)}`);
      return;
    }
    this.onMessage(message);
  }

  private markExited(reason: string): void {
    if (this.exited) {
      return;
    }
    this.exited = true;
    this.onClosed(new Error(reason));
  }
}

/**
 * HTTP 传输（Streamable HTTP）：POST JSON-RPC 到已运行的远程 MCP 服务，禁止 spawn。
 * 响应可能是 application/json，也可能是 text/event-stream（逐个解析 event data 里的 JSON-RPC）。
 * close 只断开本地连接，不向远端发送任何终止指令。
 */
class HttpTransport implements McpTransport {
  private sessionId?: string;
  private readonly inflight = new Set<AbortController>();
  private closed = false;

  constructor(
    private readonly server: McpServerConfig,
    private readonly onMessage: MessageHandler,
  ) {}

  async send(message: JsonRpcMessage): Promise<void> {
    if (this.closed) {
      throw new Error('连接已关闭');
    }
    const controller = new AbortController();
    this.inflight.add(controller);
    const timeoutMs = this.server.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);

    try {
      const res = await fetch(this.server.url as string, {
        method: 'POST',
        headers: {
          ...this.server.headers,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
        },
        body: JSON.stringify(message),
        signal,
      });

      const sid = res.headers.get('mcp-session-id');
      if (sid) {
        this.sessionId = sid;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${text ? `：${text.slice(0, 200)}` : ''}`);
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/event-stream')) {
        await this.readSse(res, message.id);
      } else {
        // application/json 或无正文（如通知返回 202）
        const text = await res.text();
        if (text.trim()) {
          this.deliverJson(text);
        }
      }
    } finally {
      this.inflight.delete(controller);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.sessionId = undefined;
    for (const controller of this.inflight) {
      controller.abort();
    }
    this.inflight.clear();
  }

  private deliverJson(text: string): void {
    const parsed = JSON.parse(text) as JsonRpcMessage | JsonRpcMessage[];
    for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
      this.onMessage(message);
    }
  }

  /** 逐个 SSE event 解析；遇到本次请求的响应即停止读取，避免挂在长连接上 */
  private async readSse(res: Response, requestId: number | string | undefined): Promise<void> {
    if (!res.body) {
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const event of events) {
        const data = event
          .split('\n')
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).replace(/^ /, ''))
          .join('\n');
        if (!data) {
          continue;
        }
        const message = JSON.parse(data) as JsonRpcMessage;
        this.onMessage(message);
        if (requestId !== undefined && isResponseTo(message, requestId)) {
          await reader.cancel();
          return;
        }
      }
    }
  }
}

/**
 * MCP 客户端（单个 server 连接）。
 * connect 按声明分流：有 command → stdio；有 url → HTTP。之后 listTools / callTool 走同一套 JSON-RPC。
 * 所有错误都是普通 Error（message 已带 server 名），交给 Executor 当 observation 回填。
 */
export class McpClient {
  private transport?: McpTransport;
  private nextId = 1;
  private readonly pending = new Map<number | string, PendingRequest>();

  constructor(private readonly server: McpServerConfig) {}

  get name(): string {
    return this.server.name;
  }

  async connect(): Promise<void> {
    if (this.transport) {
      throw this.error('已连接');
    }
    this.transport = this.server.command
      ? new StdioTransport(this.server, message => this.dispatch(message), err => this.failAll(err))
      : new HttpTransport(this.server, message => this.dispatch(message));

    try {
      await this.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: CLIENT_INFO,
      });
      await this.notify('notifications/initialized');
    } catch (err) {
      await this.close();
      throw err;
    }
  }

  async listTools(): Promise<McpToolDescriptor[]> {
    const tools: McpToolDescriptor[] = [];
    let cursor: string | undefined;
    do {
      const result = (await this.request('tools/list', cursor ? { cursor } : {})) as ToolsListResult | undefined;
      if (!result || !Array.isArray(result.tools)) {
        throw this.error('tools/list 返回缺少 tools 数组');
      }
      tools.push(...result.tools);
      cursor = result.nextCursor;
    } while (cursor);
    return tools;
  }

  async callTool(name: string, args: unknown): Promise<unknown> {
    const result = (await this.request('tools/call', { name, arguments: args ?? {} })) as CallToolResult | undefined;
    if (result?.isError) {
      const text = (result.content ?? []).map(item => item.text ?? '').join('\n');
      throw this.error(`tool "${name}" 返回错误：${text || '(无详情)'}`);
    }
    return result;
  }

  /** 断开连接。stdio 结束子进程；HTTP 只断开本地连接，不影响远端服务。 */
  async close(): Promise<void> {
    const transport = this.transport;
    if (!transport) {
      return;
    }
    this.transport = undefined;
    this.failAll(new Error('连接已关闭'));
    await transport.close();
  }

  private requireTransport(): McpTransport {
    if (!this.transport) {
      throw this.error('未连接，请先 connect()');
    }
    return this.transport;
  }

  private request(method: string, params?: unknown): Promise<unknown> {
    const transport = this.requireTransport();
    const id = this.nextId;
    this.nextId += 1;
    const timeoutMs = this.server.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.settle(id, undefined, this.error(`${method} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });

      transport
        .send({ jsonrpc: '2.0', id, method, params })
        .catch(err => this.settle(id, undefined, this.error(`${method} 发送失败：${reasonOf(err)}`)));
    });
  }

  private async notify(method: string, params?: unknown): Promise<void> {
    try {
      await this.requireTransport().send({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) });
    } catch (err) {
      throw this.error(`${method} 发送失败：${reasonOf(err)}`);
    }
  }

  private dispatch(message: JsonRpcMessage): void {
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined)) {
      if (message.error) {
        this.settle(message.id, undefined, this.error(`请求失败：${message.error.message}`));
      } else {
        this.settle(message.id, message.result, undefined);
      }
      return;
    }
    // server → client 的请求与通知本客户端暂不处理
    // eslint-disable-next-line no-console
    console.log(`[mcp:${this.server.name}] 忽略 server 消息 method=${message.method ?? '(response)'}`);
  }

  private settle(id: number | string, value: unknown, err: Error | undefined): void {
    const entry = this.pending.get(id);
    if (!entry) {
      return;
    }
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if (err) {
      entry.reject(err);
    } else {
      entry.resolve(value);
    }
  }

  private failAll(err: Error): void {
    for (const id of [...this.pending.keys()]) {
      this.settle(id, undefined, this.error(err.message));
    }
  }

  private error(message: string): Error {
    return new Error(`[mcp:${this.server.name}] ${message}`);
  }
}
