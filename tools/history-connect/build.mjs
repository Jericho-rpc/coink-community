import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here=dirname(fileURLToPath(import.meta.url)), root=resolve(here,'../..');
const upstream=join(root,'third-party/liquidity-mapper-fast');
const ui=join(root,'dist/community/liquidity');
const notices=join(root,'dist/community/order-flow-assets/licenses.txt');
const run=(args,cwd)=>execFileSync(process.execPath,args,{cwd,stdio:'inherit',windowsHide:true});
if(!existsSync(join(ui,'index.html'))||!existsSync(notices)||!existsSync(join(upstream,'node_modules/typescript/bin/tsc'))) {
  run(['scripts/build-edition.mjs','community'],root);
}
run(['node_modules/typescript/bin/tsc','-p','tsconfig.node.json'],upstream);
const output=join(here,'dist');
mkdirSync(output,{recursive:true});
const staging=mkdtempSync(join(output,'stage-'));
try {
  // The unmodified Node server resolves its static site at <cwd>/dist.
  for(const file of ['package.json','LICENSE','node_modules/ws','build/node']) {
    cpSync(join(upstream,file),join(staging,file),{recursive:true,filter:src=>!src.endsWith('.map')});
  }
  cpSync(ui,join(staging,'dist'),{recursive:true});
  cpSync(notices,join(staging,'dist/licenses.txt'));
  if(!readFileSync(join(staging,'dist/index.html'),'utf8').includes('Data: liquiditymapper.com'))throw Error('Unexpected map UI');
  const archive=join(output,'coink-liquidity-history.tar.gz');
  execFileSync(process.platform==='win32'?join(process.env.SystemRoot,'System32/tar.exe'):'tar',
    ['-czf',archive,'package.json','LICENSE','node_modules/ws','build/node','dist'],{cwd:staging,stdio:'inherit',windowsHide:true});
  console.log(archive);
} finally {
  if(dirname(realpathSync(staging))===realpathSync(output)&&/^stage-[a-z0-9]{6}$/i.test(basename(staging)))rmSync(staging,{recursive:true});
}
