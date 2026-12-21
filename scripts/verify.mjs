import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { compareStories } from '../packages/news/wire.ts';
import { walletIssue } from '../packages/wallet/browserWallet.ts';
const git = (...args) => execFileSync('git',args,{encoding:'utf8',maxBuffer:32*1024*1024}).trim();
const read = file => readFileSync(file,'utf8');
const files = git('ls-files','-z').split('\0').filter(Boolean);
const manifest = JSON.parse(read('package.json'));
assert.equal(manifest.version,JSON.parse(read('package-lock.json')).packages[''].version);
const deny = /(^|\/)(?:\.env(?!\.example$)|node_modules|\.wrangler|artifacts|\.dev\.vars|fixtures?|__tests__|tests?|mocks?)(?:$|\/)|\.(?:db|sqlite|log|pem|key|test\.tsx?|spec\.tsx?)$/i;
const secret = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{24,}|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[\w]{30,}|AKIA[A-Z0-9]{16})\b|(?:api[_-]?key|password|access[_-]?token|secret)\s*[:=]\s*['"][\w.+/=-]{20,}['"]/i;
for(const file of files){
  if(file==='core')continue;
  const publicTest=/^(?:packages\/[a-z0-9-]+\/)?tests\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:spec|test)\.tsx?$/i.test(file);
  assert((publicTest||!deny.test(file))&&!/(^|\/)\.env\.(?!example$)/.test(file), 'Excluded path: '+file);
  if(/\.(?:woff2?|png|jpg|webp|ico|jpeg|wasm|gif)$/i.test(file))continue;
  const text=read(file);
  assert(!secret.test(text), 'Review sensitive content: '+file);
  if(file.endsWith('.env.example')) assert(!/^\w+=.+/m.test(text),'Only blank environment templates: '+file);
  assert(!/^(commercial|infrastructure|extensions|apps\/(admin|website))\//.test(file),'Non-community file: '+file);
  if(/^(apps|src|packages|server|shared|tests)\/.*\.tsx?$/.test(file)) assert(!/(?:from\s*|import\s*\(?\s*)['"][^'"]*\/(?:commercial|extensions|infrastructure)\//.test(text),'Invalid import: '+file);
}
// Reject conflict markers and whitespace introduced by this change, not historic vendored code.
if(process.env.GITHUB_EVENT_NAME==='pull_request')git('-c','core.whitespace=cr-at-eol','diff','--check','HEAD^1','HEAD');
assert.equal(walletIssue({cause:{code:4001}}),'WALLET_REJECT');
assert.equal(walletIssue({code:-32002}),'WALLET_PENDING_CONNECTION');
const older={importance:4,time:1,sources:2,key:'a'}, recent={importance:2,time:2,sources:4,key:'b'};
assert(compareStories('time')(recent,older)<0);
assert(compareStories('importance')(older,recent)<0);
assert(compareStories('importance')({...older,sources:3},older)<0);
assert.equal(manifest.license,'Apache-2.0');
for(const name of ['LICENSE','NOTICE','LICENSE-MIT','THIRD_PARTY_NOTICES.md'])assert(existsSync(name));
for(const dir of ['terminal','news','data-market','wallet','ai-research','market-data','order-flow','contracts','agent-api','ui','local-storage']){
 const base='packages/'+dir+'/';
 for(const target of Object.values(JSON.parse(read(base+'package.json')).exports))assert(existsSync(base+target));
}
console.log('Verified '+files.length+' tracked files and workspace contracts');
import './check-boundaries.mjs';
import './check-market-rules.mjs';
