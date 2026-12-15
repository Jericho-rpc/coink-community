import { coinkEnv } from '../shared/legacy-coink.ts';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, realpathSync } from 'node:fs';
import { createApp, deploymentConfig } from './app.ts';
import { acquireInstanceLock } from './instance-lock.ts';
import { attachProductionFrontend } from './frontend.ts';
import { Store } from './store.ts';
import { createLocalRuntime } from './deep-runtime.ts';
import type { ProductEdition } from './edition.ts';
export { createApp, deploymentConfig, startAlertMonitor } from './app.ts';

async function main() {
  if (!process.env.DATA_DIR && coinkEnv(process.env, 'COINK_EDITION') === 'commercial' && existsSync(resolve('data/commercial/accounts.sqlite'))) throw new Error('数据目录未配置：检测到旧网站账户，请显式设置 DATA_DIR=data 或先迁移到独立目录');
  process.env.DATA_DIR ??= coinkEnv(process.env, 'COINK_EDITION') === 'commercial' ? 'data/commercial-instance' : 'data';
  const releaseInstance = acquireInstanceLock();
  try { await startServer(releaseInstance); }
  catch (error) { releaseInstance(); throw error; }
}

async function startServer(releaseInstance: () => void) {
  let edition: ProductEdition | undefined;
  let vite: { close: () => Promise<void> } | undefined;
  let httpServer: ReturnType<typeof createServer> | undefined;
  const stops: Array<() => void> = [];
  const stopWorkers = () => { for (const stop of stops.splice(0)) { try { stop(); } catch { /* Continue closing other workers. */ } } };
  try {
    if (coinkEnv(process.env, 'COINK_EDITION') === 'commercial') {
      const modulePath = resolve(coinkEnv(process.env, 'COINK_COMMERCIAL_MODULE') ?? 'commercial/server/extension.ts');
      const loaded = await import((await import('node:url')).pathToFileURL(modulePath).href) as { default?: (() => ProductEdition) | ProductEdition };
      edition = typeof loaded.default === 'function' ? loaded.default() : loaded.default;
      if (!edition || edition.id !== 'commercial') throw new Error('商业扩展入口无效');
    } else if (coinkEnv(process.env, 'COINK_EDITION') && coinkEnv(process.env, 'COINK_EDITION') !== 'community') throw new Error('COINK_EDITION 仅支持 community 或 commercial');
    process.env.VITE_COINK_BUILD_EDITION = edition ? 'commercial' : 'community';
    const deployment = deploymentConfig(edition);
    const port = Number(process.env.PORT ?? (edition ? 5174 : 5173));
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 无效');
    const production = process.env.NODE_ENV === 'production' || coinkEnv(process.env, 'COINK_RUNTIME_PRODUCTION') === '1' || process.argv.includes('--production');
    const buildDir = resolve('dist', edition ? 'commercial' : 'community');
    if (production && !existsSync(resolve(buildDir, 'index.html'))) throw new Error(`缺少${edition ? '网站版' : '开源版'}前端构建，请先运行对应 build 命令`);
    const store = new Store();
    const app = createApp(store, {}, undefined, edition), server = createServer(app); httpServer = server;
    if (production) {
      attachProductionFrontend(app, buildDir);
    } else {
      const { createServer: createViteServer } = await import('vite'); const development = await createViteServer({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' }); vite = development; app.use(development.middlewares);
    }
    await new Promise<void>((resolveReady, reject) => {
      server.once('error', reject);
      server.listen(port, deployment.host, () => { server.off('error', reject); resolveReady(); });
    });
    const startLocalWorkers = (workspaceStore: Store) => [createLocalRuntime(workspaceStore, undefined, { memory: (...args) => app.locals.researchMemory(...args) }).start()];
    stops.push(...(edition?.startBackground ? [edition.startBackground(store, startLocalWorkers)] : startLocalWorkers(store)));
    process.stdout.write(`Research server: ${deployment.publicOrigin ?? `http://${deployment.host.includes(':') ? `[${deployment.host}]` : deployment.host}:${port}`}\n`);
    let shuttingDown = false, closed = false;
    const finishShutdown = () => { if (closed) return; closed = true; void (async () => { try { await vite?.close(); } finally { try { edition?.close?.(); } finally { releaseInstance(); process.exit(process.exitCode ? Number(process.exitCode) : 0); } } })(); };
    const shutdown = () => { if (shuttingDown) return; shuttingDown = true; stopWorkers(); server.close(finishShutdown); setTimeout(finishShutdown, 4000).unref(); };
    process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
    server.on('error', () => { process.stderr.write('HTTP 服务异常，正在关闭。\n'); process.exitCode = 1; shutdown(); });
  } catch (error) {
    stopWorkers();
    httpServer?.closeAllConnections();
    if (httpServer?.listening) await new Promise<void>(resolveClosed => httpServer!.close(() => resolveClosed()));
    try { await vite?.close(); } finally { edition?.close?.(); }
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new Error(`端口 ${process.env.PORT ?? (edition ? 5174 : 5173)} 已被占用，请设置其他 PORT`);
    throw error;
  }
}
// Node resolves module paths through directory junctions, but argv may still use the alias.
const entry = process.argv[1];
if (entry && existsSync(entry) && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((error: unknown) => {
    const detail = error instanceof Error && /^(PORT|COINK_|端口|缺少|网站生产环境|商业版必须|商业扩展|数据文件|数据目录|工作区保存)/.test(error.message) ? error.message : '请检查持久化数据和应用配置';
    process.stderr.write(`服务启动失败：${detail}。\n`);
    process.exitCode = 1;
  });
}
