// Optional BTC recorder. No workspace, model credentials or wallet is needed.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const chart = resolve(root, 'third-party/liquidity-mapper-fast');
const runtime = resolve(chart, 'build/recorder');
const main = resolve(chart, 'build/node/server/main.mjs');
const site = resolve(root, 'dist/community/liquidity');
const mode = process.argv[2];
if (mode && mode !== '--prepare' && mode !== '--start') {
  throw new Error('Usage: node scripts/history-recorder.mjs [--prepare|--start]');
}
const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit', windowsHide: true });
if (mode !== '--start') {
  if (!existsSync(resolve(site, 'index.html')) || !existsSync(resolve(chart, 'node_modules/ws/package.json'))) {
    run(root, 'scripts/build-liquidity.mjs', 'community');
  }
  run(chart, 'node_modules/typescript/bin/tsc', '-p', 'tsconfig.node.json');
  cpSync(site, resolve(runtime, 'dist'), { recursive: true });
  console.log('BTC recorder prepared.');
}
if (mode !== '--prepare') {
  if (!existsSync(main) || !existsSync(resolve(runtime, 'dist/index.html'))) {
    throw new Error('Run node scripts/history-recorder.mjs --prepare first.');
  }
  // Match npm start's directory without loading other .env entries into the recorder process.
  const envFile = resolve(root, '.env');
  const configured = process.env.DATA_DIR ?? (existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')).DATA_DIR : undefined);
  const archive = resolve(root, configured || 'data', 'btc-history');
  const legacy = resolve(root, 'data', 'btc-history');
  if (archive !== legacy && process.env.DATA_DIR === undefined && existsSync(resolve(legacy, 'history.sqlite')) && !existsSync(resolve(archive, 'history.sqlite'))) {
    throw Error('检测到旧版 data/btc-history 录制库。请先停机复制到 .env 的 DATA_DIR 下，或显式指定录制进程的 DATA_DIR。Existing recorder data: copy it while stopped or set DATA_DIR explicitly.');
  }
  mkdirSync(archive, { recursive: true });
  process.chdir(runtime);
  Object.assign(process.env, {
    PORT: '18762', ENABLE_LIVE_FEEDS: 'true', CANDLE_INTERVAL: '1m', HYPERTRACKER_MODE: 'disabled',
    HISTORY_DB: resolve(archive, 'history.sqlite'), QUOTA_FILE: resolve(archive, 'provider-quota.json'),
  });
  for (const key of ['HLM_ALLOWED_HOSTS', 'ENABLE_HYPERTRACKER', 'HYPERTRACKER_API_KEY']) delete process.env[key];
  console.log('BTC · http://127.0.0.1:18762/api/health · Ctrl+C to stop');
  await import(pathToFileURL(main).href);
}
