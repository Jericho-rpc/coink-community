import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {posix} from 'node:path';
import assert from 'node:assert/strict';
const read=p=>readFileSync(p,'utf8');
const edges=new Set();
for(const name of readdirSync('packages',{recursive:true})){
  const file='packages/'+name.replaceAll('\\','/');
  if(!/\.tsx?$/.test(file)||file.includes('/node_modules/'))continue;
  for(const [,id] of read(file).matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"]([^'"]+)['"]/g)){
    if(!id.startsWith('.'))continue;
    const target=posix.normalize(posix.join(posix.dirname(file),id));
    assert(!/^(apps|extensions|infrastructure)\//.test(target),`Use @coink/edition: ${file} -> ${id}`);
    if(/^(src|server)\//.test(target))edges.add(file.split('/')[1]+' -> '+target);
  }
}
const baseline='scripts/host-imports.json';
if(process.argv.includes('--record'))writeFileSync(baseline,JSON.stringify([...edges].sort(),null,2)+'\n');
const allowed=new Set(JSON.parse(read(baseline)));
assert.deepEqual([...edges].filter(e=>!allowed.has(e)),[],'New host dependencies: use package exports or inject the edition adapter');
assert(read('index.html').includes('src="/src/ui/terminal/main.tsx"'));
assert(!read('vite.config.ts').includes('terminal/main.tsx'));
console.log('Existing workspace-to-host edges:',edges.size);
