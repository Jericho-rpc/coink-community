import { existsSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const cwd=resolve(root,'third-party/liquidity-mapper-fast');
const edition=process.argv[2];
if (!['community','commercial'].includes(edition)) throw new Error('Unknown edition');
const output=resolve(root, 'dist', edition, 'liquidity');
const run=(...args)=>execFileSync(process.execPath,args,{cwd,stdio:'inherit',windowsHide:true,env:{...process.env,HLM_SOURCEMAP:'off'}});
// Keep LiquidityMapperFast on the compiler, Vite and ws versions in its own lockfile.
if (!['typescript/bin/tsc','vite/bin/vite.js','ws/package.json'].every(path=>existsSync(resolve(cwd,'node_modules',path)))) {
  const npm=process.env.npm_execpath ?? resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  if (!existsSync(npm)) throw new Error('Run npm ci --include=dev --ignore-scripts --prefix third-party/liquidity-mapper-fast');
  run(npm,'ci','--include=dev','--ignore-scripts','--no-audit','--no-fund');
}
run('node_modules/typescript/bin/tsc','--noEmit');
run('node_modules/vite/bin/vite.js','build','--config','vite.config.mts','--outDir',output,'--logLevel','warn');
for (const name of ['coins.json', 'scripts.json', 'script-reference.md']) {
  await copyFile(resolve(cwd, 'src/app/public', name), resolve(output, name));
}
await copyFile(resolve(root, 'public/coink.svg'), resolve(output, 'coink.svg'));
await copyFile(resolve(cwd,'LICENSE'),resolve(output,'LICENSE.txt'));
