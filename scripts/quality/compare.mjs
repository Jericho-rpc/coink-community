import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const options={};let requireProvider=false;
for(let i=2;i<process.argv.length;i++){const key=process.argv[i];if(key==='--require-provider'){assert(!requireProvider);requireProvider=true;continue;}assert(['--baseline','--candidate','--review','--output'].includes(key)&&!options[key]&&process.argv[i+1],'usage: quality:compare -- --baseline old.json --candidate new.json [--require-provider --review review.json] [--output new-comparison.json]');options[key]=process.argv[++i];}
assert(options['--baseline']&&options['--candidate'],'Both reports are required');
const read=async file=>{const bytes=await fs.readFile(path.resolve(file));return {value:JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,'')),sha256:sha(bytes)};};
const before=await read(options['--baseline']),after=await read(options['--candidate']),a=before.value,b=after.value;
const fixtureBytes=await fs.readFile(new URL('fixtures-v1.json',import.meta.url)),fixture=JSON.parse(fixtureBytes),oracle={};
for(const name of ['compare.mjs','fixtures-v1.json','README.md','regression.mjs'])oracle['scripts/quality/'+name]=sha(await fs.readFile(new URL(name,import.meta.url)));
const localOracleSha256=sha(JSON.stringify(Object.entries(oracle)));
const issues=[];function check(passed,reason){if(!passed)issues.push(reason);}
function validate(report,label){
  check(report.schema==='coink-model-quality-run-v1',label+': unsupported schema');
  check(['offline','provider'].includes(report.mode),label+': invalid mode');
  check(report.summary?.complete===true,label+': incomplete run');
  check(Array.isArray(report.protocols)&&report.protocols.length>0&&new Set(report.protocols).size===report.protocols.length&&report.protocols.every(p=>['chat-completions','responses'].includes(p)),label+': invalid protocols');
  const expected=(report.protocols??[]).flatMap(p=>['Q01','Q02','Q03','Q04','Q05','Q06','Q07','Q08','Q09'].map(id=>p+':'+id)).sort(),actual=(report.results??[]).map(r=>r.key).sort();
  check(JSON.stringify(actual)===JSON.stringify(expected),label+': omitted, duplicate or unexpected cases');
  check((report.results??[]).every(r=>typeof r.passed==='boolean'),label+': invalid task verdict');
  const passed=(report.results??[]).filter(r=>r.passed===true).length;
  check(report.summary?.total===actual.length&&report.summary?.expected===expected.length&&report.summary?.passed===passed&&report.summary?.failed===actual.length-passed&&report.summary?.automatedGoalsPassed===(passed===expected.length),label+': inconsistent totals');
  check(report.network?.blockedUnrelatedDestinations===0&&(report.diagnostics??[]).length===0,label+': network/runner failure');
  check(report.productionApproved===false&&report.providerQualityAccepted===false,label+': run claims unsupported signoff');
  check(/^[a-f0-9]{64}$/.test(report.fixture?.sha256??'')&&/^[a-f0-9]{64}$/.test(report.oracleSha256??''),label+': missing fixture/oracle binding');
  check(report.fixture?.sha256===sha(fixtureBytes),label+': report does not use this frozen fixture');
  check(report.oracleSha256===localOracleSha256,label+': report does not use this checker');
  check(JSON.stringify(report.fixture?.cases)===JSON.stringify(fixture.cases.map(({id,category,title,goal,humanReview})=>({id,category,title,goal,humanReview}))),label+': altered task goals or rubric');
  check((report.results??[]).every(r=>{const task=fixture.cases.find(t=>t.id===r.id);return task&&r.key===r.protocol+':'+r.id&&r.category===task.category&&r.title===task.title&&r.goal===task.goal;}),label+': task result does not match frozen goal');
  check(report.source?.sha256===sha(JSON.stringify(report.source?.files??{})),label+': inconsistent source binding');
  if(report.mode==='provider')check(report.requiresHumanReview===true&&report.network?.realProviderCalls>0,label+': provider run has no actual provider evidence');
}
validate(a,'baseline');validate(b,'candidate');
check((b.results??[]).every(r=>r.passed===true),'Candidate contains a failed task');
check(a.fixture?.sha256===b.fixture?.sha256,'Frozen inputs/goals differ; compare the same fixture revision');
check(a.oracleSha256===b.oracleSha256,'Checker changed; rerun baseline and candidate with the same checker');
check(JSON.stringify(a.fixture)===JSON.stringify(b.fixture),'Task goals or rubrics differ');
check(JSON.stringify(a.protocols)===JSON.stringify(b.protocols),'Protocol coverage differs');
check(a.mode===b.mode,'Offline and provider reports have different evidence scope');
const regressions=(b.results??[]).filter(r=>r.passed!==true).map(r=>r.key);
let reviewed=false;
if(requireProvider||options['--review']){
  check(a.mode==='provider'&&b.mode==='provider','Provider upgrade gate requires two real-provider reports');
  if(!options['--review'])issues.push('Human review of both reports is required');
  else{
    const {value:review}=await read(options['--review']);
    check(review.schema==='coink-model-quality-review-v1','Unsupported human review schema');
    check(review.baselineSha256===before.sha256&&review.candidateSha256===after.sha256,'Human review does not bind these exact reports');
    check(typeof review.reviewer==='string'&&review.reviewer.trim().length>0&&Number.isFinite(Date.parse(review.reviewedAt)),'Reviewer and review time are required');
    const expected=(b.results??[]).map(r=>r.key).sort(),keys=(review.cases??[]).map(r=>r.key).sort();
    check(JSON.stringify(keys)===JSON.stringify(expected),'Human review omits or duplicates a task');
    check((review.cases??[]).every(r=>['pass','fail'].includes(r.baseline)&&r.candidate==='pass'&&typeof r.note==='string'&&r.note.trim()&&(a.results.find(t=>t.key===r.key)?.passed!==false||r.baseline==='fail')),'Every task needs a truthful baseline verdict, passing candidate and concrete review note');
    reviewed=issues.length===0;
  }
}
const cases=(b.results??[]).map(r=>{const old=(a.results??[]).find(t=>t.key===r.key);return {key:r.key,category:r.category,goal:r.goal,baselinePassed:old?.passed??null,candidatePassed:r.passed,change:old?.passed===r.passed?'unchanged':r.passed?'improved':'regressed'};});
const sourceChanges=[...new Set([...Object.keys(a.source?.files??{}),...Object.keys(b.source?.files??{})])].sort().filter(p=>a.source?.files?.[p]!==b.source?.files?.[p]);
const comparison={schema:'coink-model-quality-comparison-v1',at:new Date().toISOString(),baseline:{path:path.resolve(options['--baseline']),sha256:before.sha256,sourceSha256:a.source?.sha256,model:a.model},candidate:{path:path.resolve(options['--candidate']),sha256:after.sha256,sourceSha256:b.source?.sha256,model:b.model},fixtureSha256:b.fixture?.sha256,oracleSha256:b.oracleSha256,mode:b.mode,sourceChanges,cases,regressions,issues,comparisonPassed:issues.length===0,providerTaskComparisonAccepted:reviewed,productionApproved:false,notice:reviewed?'有限供应商任务比较已含人工审核；不构成整项生产签核。':'仅自动化任务流程比较；真实模型升级还须供应商报告与逐项人工审核。'};
if(options['--output']){const output=path.resolve(options['--output']);await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(comparison,null,2)+'\n',{flag:'wx'});}
console.log(JSON.stringify(comparison,null,2));if(issues.length)process.exitCode=1;
