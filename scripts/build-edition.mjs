import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const edition = process.argv[2];
if (!['community', 'commercial'].includes(edition)) throw new Error('edition must be community or commercial');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const node = process.execPath;
const run = (args, env = process.env) => {
  const result = spawnSync(node, args, { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run([resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit']);
run([resolve(root, 'node_modules/vite/bin/vite.js'), 'build'], { ...process.env, VITE_COINK_BUILD_EDITION: edition });
run([resolve(root, 'scripts/build-liquidity.mjs'), edition]);
run([resolve(root, 'scripts/asset-report.mjs')]);
