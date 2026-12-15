import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const edition = process.argv[2];
if (!['community', 'commercial'].includes(edition)) throw new Error('edition must be community or commercial');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
if (edition === 'commercial' && !existsSync(resolve(root, 'commercial/tsconfig.json'))) throw new Error('此源码仅包含 Community；Commercial 需要独立私有扩展。');
const node = process.execPath;
const run = (args, env = process.env) => {
  const result = spawnSync(node, args, { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run([resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit']);
if (edition === 'commercial') run([resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', resolve(root, 'commercial/tsconfig.json')]);
run([resolve(root, 'node_modules/vite/bin/vite.js'), 'build'], { ...process.env, VITE_COINK_BUILD_EDITION: edition });
run([resolve(root, 'scripts/build-liquidity.mjs'), edition]);
