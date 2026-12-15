import {z} from 'zod';
import type {PersonalStrategy,StrategySource,StrategySpec} from './runtime.ts';
import {compileStrategyText} from './strategy-compiler.ts';
import {strategySourceQuestions} from './strategy-material.ts';

export type StrategyReviewIssue={id:string;message:string;sourceId?:string};
export const strategyResolutionSchema=z.object({issueId:z.string().min(1).max(100),action:z.enum(['rewrite','exclude']),note:z.string().trim().min(4).max(500)}).strict();
export const strategyReviewInputSchema=z.object({confirmed:z.literal(true),sourceKey:z.string().max(10000),meaningKey:z.string().max(12000),resolutions:z.array(strategyResolutionSchema).max(40)}).strict();
export type StrategyReviewInput=z.infer<typeof strategyReviewInputSchema>;
export const strategyMaterialReviewSchema=z.object({version:z.literal('material-review-v1'),sourceKey:z.string().max(10000),meaningKey:z.string().max(12000),issues:z.array(z.object({id:z.string(),message:z.string().max(700),sourceId:z.string().optional()}).strict()).max(40),resolutions:z.array(strategyResolutionSchema).max(40),reviewedAt:z.number().int().positive(),revision:z.number().int().positive()}).strict();
export type StrategyMaterialReview=z.infer<typeof strategyMaterialReviewSchema>;
const sorted=(value:unknown):unknown=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,sorted(v)])):value;
export function strategyMeaningKey(spec:StrategySpec,scope?:{symbol:string;interval:string}){return JSON.stringify(sorted({...scope?{scope:{symbol:scope.symbol,interval:scope.interval}}:{},direction:spec.direction,entryRules:spec.entryRules.map(r=>r.type==='volume_expansion'&&r.comparison==='gte'?{...r,comparison:undefined}:r),exitRules:spec.exitRules.map(r=>r.type==='volume_expansion'&&r.comparison==='gte'?{...r,comparison:undefined}:r),stopLossPercent:spec.stopLossPercent,takeProfitPercent:spec.takeProfitPercent,maxHoldBars:spec.maxHoldBars}));}
export function strategySourceKey(sources:StrategySource[]){return JSON.stringify(sources.map(s=>({id:s.id,hash:s.hash,status:s.status,warning:s.warning??''})));}
export function strategyReviewIssues(sources:StrategySource[],spec:StrategySpec):StrategyReviewIssue[]{
 const local=compileStrategyText(sources.filter(s=>s.status==='ready').map(s=>s.text).join('\n\n'));
 const issues:StrategyReviewIssue[]=local.questions.map((message,i)=>({id:'material-'+(i+1),message}));
 for(const source of sources)if(source.status==='error'||source.warning)issues.push({id:'source-'+source.id,sourceId:source.id,message:strategySourceQuestions([source])[0]});
 if(strategyMeaningKey(local)!==strategyMeaningKey(spec))issues.push({id:'rule-mapping',message:'当前规则与本地从材料提取的条件不同。请逐项核对方向、入场、离场与风控，并记录哪些条件被改写或排除；模型或人工草案不能据此宣称完整理解。'});
 return issues;
}
export function strategyReviewMatches(strategy:Pick<PersonalStrategy,'sources'|'spec'|'materialReview'|'symbol'|'interval'>){
 const review=strategy.materialReview;if(!review)return false;
 const issues=strategyReviewIssues(strategy.sources,strategy.spec);
 return review.version==='material-review-v1'&&review.sourceKey===strategySourceKey(strategy.sources)&&review.meaningKey===strategyMeaningKey(strategy.spec,strategy)
  &&JSON.stringify(sorted(review.issues))===JSON.stringify(sorted(issues))&&review.resolutions.length===issues.length&&new Set(review.resolutions.map(r=>r.issueId)).size===issues.length
  &&issues.every(issue=>review.resolutions.some(r=>r.issueId===issue.id&&r.note.trim().length>=4&&(!issue.sourceId||r.action==='exclude')));
}
