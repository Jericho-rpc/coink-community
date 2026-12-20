import {randomUUID} from 'node:crypto';
import type {Express} from 'express';
import {agentChallenge,type AgentChallenge} from '../../shared/agent.ts';
import {studyData,type StudyData} from '../../shared/market-study.ts';
import {chartSnapshotSchema} from '../../server/chart-assistant.ts';
import type {ChartSnapshotInput} from '../../shared/chart.ts';
import {chartKey,checkStudyData} from '../../server/study-facts.ts';
export type Frozen={data:StudyData;snapshot?:ChartSnapshotInput;snapshotIssue?:string};
export function mountAgentReads(app:Express,owner:()=>string){
 const pending=new Map<string,{scope:string;job:AgentChallenge;symbol:string;started:number;finish:(f?:Frozen)=>void}>();
 app.post('/api/study/:requestId/read',(req,res,next)=>{
   if(!req.body?.agent)return next();
   const job=agentChallenge.safeParse(req.body.agent),entry=job.success&&pending.get(job.data.id);
   if(!entry||!job.success||entry.scope!==owner()||entry.job.request!==req.params.requestId||JSON.stringify(job.data)!==JSON.stringify(entry.job))return void res.status(409).json({error:'Expired read'});
   const j=entry.job;
   try{
     if(req.body.data){
       const data=studyData.parse(req.body.data),parsed=chartSnapshotSchema.optional().safeParse(req.body.snapshot);
       let snapshot=parsed.success?parsed.data:undefined;
       let snapshotIssue=parsed.success?'No chart frame available at the requested cutoff':'Chart series or interval unsupported';
       if(data.observed!==j.observed||data.market.id!==j.market||data.interval!==j.tf||data.event!==!!j.range||j.range&&(data.from!==j.range.from||data.to!==j.range.to))throw Error();
       if(snapshot&&(snapshot.desk||snapshot.isDemo||snapshot.symbol!==entry.symbol||snapshot.interval!==data.interval||snapshot.capturedAt!==Math.floor(data.observed/1000)||!snapshot.market||chartKey(snapshot.market)!==j.market)){snapshot=undefined;snapshotIssue='Chart identity or capture time changed'}
       checkStudyData(data,entry.symbol,entry.started);
       if(snapshot)try{checkStudyData(data,entry.symbol,entry.started,snapshot)}catch{snapshot=undefined;snapshotIssue='Chart and market samples differ at cutoff; wait for a synchronized frame'}
       entry.finish({data,snapshot,snapshotIssue:snapshot?undefined:snapshotIssue});
     }else entry.finish();
     res.json({accepted:true});
   }catch{entry.finish();res.status(400).json({error:'Invalid snapshot'});}
 });
 return (params:Omit<AgentChallenge,'id'>,symbol:string,started:number,signal:AbortSignal,emit:(j:AgentChallenge)=>void)=>new Promise<Frozen|undefined>(resolve=>{
   const job=agentChallenge.parse({...params,id:randomUUID()});
   const finish=(data?:Frozen)=>{pending.delete(job.id);clearTimeout(timer);signal.removeEventListener('abort',stop);resolve(data)};
   const stop=()=>finish(),timer=setTimeout(stop,30000);
   if(signal.aborted)return stop();
   pending.set(job.id,{job,symbol,started,scope:owner(),finish});signal.addEventListener('abort',stop,{once:true});emit(job);
 });
}
