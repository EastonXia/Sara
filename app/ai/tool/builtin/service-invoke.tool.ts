import type { BuiltinToolFactory } from '../tool.interface';

/** service.invoke 的入参 */
interface ServiceInvokeInput {
  service: string;
  method: string;
  args?: unknown[];
}

type AnyMethod = (...args: unknown[]) => unknown;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInvokeInput(value: unknown): value is ServiceInvokeInput {
  return (
    isRecord(value) &&
    typeof value.service === 'string' &&
    value.service.length > 0 &&
    typeof value.method === 'string' &&
    value.method.length > 0 &&
    (value.args === undefined || Array.isArray(value.args))
  );
}

/** 反射调用 Nest 已注册 Service 的方法。依赖从 deps.moduleRef 获取。 */
const serviceInvokeTool: BuiltinToolFactory = ({ moduleRef }) => ({
  name: 'service.invoke',
  description: '调用已注册 Service 的方法',
  source: 'builtin',
  inputSchema: {
    type: 'object',
    properties: {
      service: { type: 'string', description: 'Service 的 provider token' },
      method: { type: 'string', description: '方法名，不允许以 _ 开头' },
      args: { type: 'array', items: {} },
    },
    required: ['service', 'method'],
  },
  async execute(input: unknown): Promise<unknown> {
    if (!isInvokeInput(input)) {
      throw new Error('service.invoke: need { service, method, args? }');
    }
    const { service, method, args = [] } = input;
    if (method.startsWith('_')) {
      throw new Error(`service.invoke: private method not allowed: ${method}`);
    }

    const instance = moduleRef.get<Record<string, unknown>>(service, { strict: false });
    const fn = instance[method];
    if (typeof fn !== 'function') {
      throw new Error(`service.invoke: ${service}.${method} is not a function`);
    }
    return (fn as AnyMethod).apply(instance, args);
  },
});

export default serviceInvokeTool;
