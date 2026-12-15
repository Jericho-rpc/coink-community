import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { resolve } from 'node:path';

const edition = process.argv[2];
if (!['community', 'commercial'].includes(edition)) throw new Error('edition must be community or commercial');
if (edition === 'commercial' && !existsSync(resolve('commercial/server/extension.ts'))) throw new Error('此源码仅包含 Community；Commercial 需要独立私有扩展。');
if (existsSync(resolve('.env'))) loadEnvFile(resolve('.env'));
const port = process.env.PORT ?? (edition === 'commercial' ? '5174' : '5173');
const server = spawn(process.execPath, ['--env-file-if-exists=.env', '--use-env-proxy', '--import', 'tsx', 'server/index.ts', ...(process.argv.includes('--production') ? ['--production'] : [])], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: port, COINK_EDITION: edition, VITE_COINK_BUILD_EDITION: edition, ...(process.argv.includes('--production') ? { COINK_RUNTIME_PRODUCTION: '1' } : {}) },
  stdio: 'inherit',
  windowsHide: true,
});
server.on('exit', code => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
