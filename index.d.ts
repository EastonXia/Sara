/**
 * 包根类型入口：与 index.js 的导出对应。
 */
export declare function frontendBuild(env: string): void;

export declare function serverStart(options?: Record<string, unknown>): Promise<unknown>;

export * from './dist/nest-public';
