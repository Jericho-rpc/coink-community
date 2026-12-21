import {readFileSync,statSync,mkdirSync,writeFileSync} from 'node:fs';
const root='dist/community/';
const manifest=JSON.parse(readFileSync(root+'.vite/manifest.json','utf8'));
const report={};
for(const [id,entry] of Object.entries(manifest)){
  if(!entry.isEntry&&!entry.isDynamicEntry)continue;
  const files=new Set(),seen=new Set();
  function visit(key){
    if(seen.has(key))return;
    seen.add(key);
    const chunk=manifest[key];files.add(chunk.file);
    chunk.css?.forEach(f=>files.add(f));chunk.imports?.forEach(visit);
  }
  visit(id);
  report[id]={entry:entry.isEntry?'initial':'dynamic',bytes:statSync(root+entry.file).size,withStaticImports:[...files].reduce((sum,f)=>sum+statSync(root+f).size,0)};
}
mkdirSync('artifacts',{recursive:true});
writeFileSync('artifacts/entry-sizes.json',JSON.stringify(report,null,2));
console.log('JS/CSS entry graph (raw bytes, shared imports counted once per entry):',report['index.html']);
