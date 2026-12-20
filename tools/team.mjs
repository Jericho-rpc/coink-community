// Node 24+. Only squash verification needs GitHub CLI; no network for local checks.
import fs from 'node:fs';
import path from 'node:path';

import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
const root=fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024});
const fail=m=>{throw new Error(m)};
const names=out=>out.split('\0').filter(Boolean);
const skills=path.join(root,'tools/team/skills');
const roles=fs.existsSync(skills)?fs.readdirSync(skills).filter(x=>/^coink-[a-z0-9-]+$/.test(x)):['coink-core','coink-terminal','coink-research','coink-market','coink-x402','coink-qa','coink-release'];
const main='refs/remotes/origin/main';
const isPrivate=fs.existsSync(path.join(root,'.gitmodules'));
const slug='coinksi/coink-community';
function verifyIntegration(task,number){
 const ancestor=ref=>{try{git('merge-base','--is-ancestor',head,ref);return true}catch{return false}};
 if(ancestor(main)||branch.startsWith('codex/')&&ancestor('refs/heads/codex/integration'))return {sha:head};
 if(!/^\d+$/.test(number||''))fail('Squash merge: git fetch origin main, then release <id> merged <PR number>');
 const pr=JSON.parse(execFileSync('gh',['api','repos/'+slug+'/pulls/'+number],{cwd:root,encoding:'utf8'}));
 if(!pr.merged||pr.base.ref!=='main'||pr.base.repo.full_name!==slug||pr.head.sha!==head||pr.head.ref!==task.branch||!pr.merge_commit_sha)fail('PR does not match task HEAD and main');
 git('merge-base','--is-ancestor',pr.merge_commit_sha,main);
 return {sha:pr.merge_commit_sha,pr:Number(number)};
}
const [cmd='status',id,role,...files]=process.argv.slice(2);
const head=git('rev-parse','HEAD').trim();
const branch=git('branch','--show-current').trim();
const common=fs.realpathSync(path.resolve(root,git('rev-parse','--git-common-dir').trim()));
const dir=path.join(common,'coink-team'),state=path.join(dir,'board.json');
const board=()=>fs.existsSync(state)?JSON.parse(fs.readFileSync(state,'utf8')):{};
const now=()=>new Date().toISOString();
const changes=base=>[...new Set([...names(git('diff','--no-renames','--name-only','-z',base,'--')),...names(git('diff','--cached','--no-renames','--name-only','-z','--')),...names(git('ls-files','--others','--exclude-standard','-z'))])];
const key=s=>s.normalize('NFC').toLowerCase();
const overlaps=(a,b)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
function canonical(file){
 const s=file.replaceAll('\\','/');
 if(!s||s.split('/').some(p=>/^(?:\.git(?:$)|\.env(?!\.example$)|node_modules$|\.wrangler$)/i.test(p)&&!['.gitignore','.gitattributes'].includes(p))||s.split('/').some(p=>!p||p==='.'||p==='..'||/[ .]$/.test(p)||/[:*?"<>|\x00-\x1f]/.test(p))||/^(?:\.git(?:\/|$)|artifacts\/|dist\/|data\/|validation-tmp\/)|(?:^|\/)(?:node_modules|\.wrangler)(?:\/|$)|(?:^|\/)\.env(?!\.example$)/i.test(s))fail('无效范围: '+file);
 let p=root;
 for(const part of s.split('/')){p=path.join(p,part);if(fs.existsSync(p)&&fs.lstatSync(p).isSymbolicLink())fail('不能经联接写入: '+s)}
 if(isPrivate && s.startsWith('core/'))fail('Edit shared code in the community repository');
 if(fs.existsSync(p)&&!fs.statSync(p).isFile()&&!(isPrivate&&s==='core'))fail('只认领具体文件: '+s);
 return s;
}
function runTask(){

 if(cmd==='status'){
  console.log({root,branch,head,localChanges:changes('HEAD').length,base:main,skills:roles.length});
  for(const t of Object.values(board()))if(!t.closed)console.log(t);return;
 }
 if(!['claim','extend','check','release'].includes(cmd)||!id||!/^([a-z0-9]+-)*[a-z0-9]+$/.test(id)||id.length>64)fail('用法见 docs/team.md：status | install | claim id role files… | extend id files… | check id | release id');
 fs.mkdirSync(dir,{recursive:true});const lock=path.join(dir,'writing');
 try{fs.mkdirSync(lock)}catch{fail('协作台账正在写入，请稍后重试；不要自动抢锁')}
 try{
  const b=board();let t=Object.hasOwn(b,id)?b[id]:null;
  if(cmd==='claim'){
   if(t||id==='constructor'||id==='integration'||id.startsWith('team-base-'))fail('任务号已使用');
   if(!roles.includes('coink-'+role)||!files.length)fail('角色或范围缺失');
   if(!/^(feature|fix|hotfix|refactor|perf|design|docs|chore|ci|sync|codex)\//.test(branch)||branch.split('/').slice(1).join('/')!==id)fail('Use <type>/'+id);
   if(changes('HEAD').length)fail('仅在干净任务树认领。原始混合目录不能直接分派');
   if(Object.values(b).some(x=>!x.closed&&(key(x.root)===key(root)||x.branch===branch)))fail('该树已有在途任务');
   git('merge-base','--is-ancestor',main,'HEAD');
   t={id,role,root,branch,base:head,started:now(),files:[]};
  }else if(!t||t.closed||t.root!==root||t.branch!==branch)fail('非当前树的有效任务');
  if(cmd==='claim'||cmd==='extend'){
   const add=(cmd==='claim'?files:[role,...files]).map(canonical);
   for(const f of add){for(const other of Object.values(b))if(!other.closed&&other.id!==id&&other.files.some(x=>overlaps(key(x),key(f))))fail(f+' 已由 '+other.id+' 认领');if(!t.files.includes(f))t.files.push(f)}
  }else{
   git('merge-base','--is-ancestor',t.base,'HEAD');
   const changed=changes(t.base);for(const f of changed)canonical(f);const extra=changed.filter(f=>!t.files.includes(f));
   if(extra.length)fail('超出任务范围：'+extra.join(', '));
   if(git('ls-files','-u').trim())fail('存在未解决的合并冲突');
   console.log({id,base:t.base,head,changed});
   if(cmd==='check')return;
   if(changes('HEAD').length)fail('仍有未提交修改，不能释放');
   if(role!=='merged'&&role!=='cancelled')fail('集成后使用 release id merged，取消使用 release id cancelled');
   if(role==='merged')t.integration=verifyIntegration(t,files[0]);
   if(role==='cancelled'&&head!==t.base)fail('已有提交，需先由集成人处理');
   t.closed=now();t.result=role;t.head=head;
  }
  b[id]=t;const tmp=state+'.'+randomUUID();fs.writeFileSync(tmp,JSON.stringify(b,null,2),{flag:'wx'});fs.renameSync(tmp,state);console.log(t);
 }finally{fs.rmdirSync(lock)}
}
try{runTask()}catch(e){console.error(e.message);process.exitCode=1}
