import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=file=>readFileSync(file,'utf8');
const {version}=JSON.parse(read('package.json'));
const lock=JSON.parse(read('package-lock.json'));
assert.equal(lock.version,version);
assert.equal(lock.packages[''].version,version);
for(const [file,pattern] of [
  ['NOTICE',/^CoinK Community ([\d.]+)/],['README.md',/alt="v([\d.]+)"/],['README.zh-CN.md',/>v([\d.]+) ·/],
  ['CHANGELOG.md',/^## ([\d.]+)/m],['public/guide.html',/<h1>[^<]* · ([\d.]+)</],
  ['packages/terminal/App.tsx',/<h3>CoinK ([\d.]+)</],['packages/data-market/data-market.ts',/version:'([\d.]+)', routes/]
])assert.equal(read(file).match(pattern)?.[1],version,file);
const tag=process.argv[2]??(process.env.GITHUB_REF_TYPE==='tag'?process.env.GITHUB_REF_NAME:null);
if(tag){
  assert.equal(tag,'v'+version,'Release tag');
  assert(!read('CHANGELOG.md').split('## ')[1].split('\n')[0].includes('Unreleased'),'Date the changelog before tagging');
}
console.log('Community source version',version,tag??'(no release tag requested)');
