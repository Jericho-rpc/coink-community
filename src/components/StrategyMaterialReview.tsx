import {useEffect,useMemo,useState} from 'react';
import {useLanguage,useText} from '../language';
import type {PersonalStrategy,StrategySpec} from '../../shared/runtime';
import {STRATEGY_CAPABILITIES,strategyTextCoverage} from '../../shared/strategy-coverage';
import {strategyReviewIssues,strategyReviewMatches,strategyMeaningKey,strategySourceKey,type StrategyReviewInput} from '../../shared/strategy-review';

export type {StrategyReviewInput} from '../../shared/strategy-review';
function issueText(issue:{id:string;message:string},t:ReturnType<typeof useText>){
 return issue.id==='rule-mapping'?t(issue.message,'The rules differ from the source text. Check direction, entry, exit and risk limits. Record which conditions were changed or excluded.'):issue.message;
}
const capabilitiesEn=[
 ['Price and MA','Close above, below or crossing an SMA or EMA (2–500 bars).'],
 ['Two MAs','Compare two SMAs or EMAs in the specified order, by position or crossover (2–500 bars).'],
 ['RSI','2–500 bars; strictly above or below a threshold of 0–100.'],
 ['Range break','Close beyond the high or low of the prior 2–500 bars, excluding the current bar.'],
 ['Volume','At least or strictly above 1–100× the average of the prior 2–500 bars.'],
 ['Risk and conditions','One direction. All entry rules, any exit rule. Stop loss (0, 50]%, take profit (0, 200]%, holding limit 1–1,000 bars.'],
 ['Unsupported','Custom scripts, multiple timeframes, time filters, return filters, equality or negation in text, and other unlisted indicators and structures.'],
] as const;
export function StrategyCapabilities(){
 const t=useText(),rows=useLanguage()==='en'?capabilitiesEn:STRATEGY_CAPABILITIES;
 return <details className="deep-section"><summary>{t('支持的策略条件与范围','Supported conditions and limits')}</summary>
  <p>{t('周期按已收盘的 K 线根数计算。仅监测，不下单。','Periods count closed bars. Monitoring never places orders.')}</p>
  <table><tbody>{rows.map(([name,scope])=><tr key={name}><th scope="row">{name}</th><td>{scope}</td></tr>)}</tbody></table>
 </details>;
}
export function StrategyMaterialAudit({strategy}:{strategy:PersonalStrategy}){
 const t=useText();
 const issues=useMemo(()=>strategyReviewIssues(strategy.sources,strategy.spec),[strategy.sources,strategy.spec]);
 const coverage=useMemo(()=>strategy.sources.filter(s=>s.status==='ready').map(source=>({source,receipt:strategyTextCoverage(source.text)})),[strategy.sources]);
 const reviewed=strategyReviewMatches(strategy);
 const title=t('材料与规则核对','Source and rule review');
 return <section aria-label={title} className="deep-section strategy-coverage"><h3>{title}</h3>
 <p>{coverage.reduce((n,x)=>n+x.receipt.chars,0)} {t('字符已读取','characters read')} · {strategy.sources.filter(s=>s.status==='error').length} {t('个来源未读取','unread sources')} · {issues.length} {t('项需核对','issues')}{reviewed?t(' · 已记录处理依据',' · Reviewed'):''}</p>
 {issues.length>0&&<details open={!reviewed}><summary>{t('未转换、缺失与规则差异','Unmatched text, gaps and differences')} ({issues.length})</summary>{issues.map(issue=><article key={issue.id}><p>{issueText(issue,t)}</p>{reviewed&&strategy.materialReview?.resolutions.filter(r=>r.issueId===issue.id).map(r=><p key={r.issueId}>{r.action==='exclude'?t('明确排除','Excluded'):t('改写为当前规则','Rewritten as a rule')} · {r.note}</p>)}</article>)}</details>}
 <details><summary>{t('逐句查看识别范围','Review source clauses')}</summary>
  <p>{t('匹配片段不代表整句已转换，只有结构化规则参与监测。','A text match may cover only part of a clause. Only the listed rules are monitored.')}</p>
  {coverage.map(({source,receipt})=><section key={source.id}><h4>{source.name} · {receipt.total} {t('分句','clauses')}</h4>
   {receipt.clauses.map(c=><article key={c.index}><p>{c.index}. {c.text}{c.truncated?t('（摘录，完整内容见原始资料）',' (Excerpt. See source for full text.)'):''}</p>
    <small>{t('语法匹配：','Matched: ')}{c.recognized.join(' · ')||t('无','None')} · {c.remainder?t('未转换：','Unmatched: ')+c.remainder:t('无剩余文字，仍需核对规则参数及组合。','No text left over. Check parameters and combinations.')}</small></article>)}
   {receipt.omitted>0&&<p>{t(`另有 ${receipt.omitted} 分句已检查，完整内容见原始资料。`,`${receipt.omitted} more clauses checked. See original source.`)}</p>}
  </section>)}
 </details>
 <StrategyCapabilities/></section>;
}
export function StrategyReviewEditor({strategy,spec,onChange,onResolved}:{strategy:PersonalStrategy;spec:StrategySpec;onChange:(value:StrategyReviewInput|null)=>void;onResolved:()=>void}){
 const t=useText();
 const issues=useMemo(()=>strategyReviewIssues(strategy.sources,spec),[strategy.sources,spec]),key=JSON.stringify(issues)+strategyMeaningKey(spec,strategy);
 const [accepted,setAccepted]=useState(false),[notes,setNotes]=useState<Record<string,{action:'rewrite'|'exclude';note:string}>>({});
 useEffect(()=>setAccepted(false),[key]);
 const ready=issues.every(i=>(notes[i.id]?.note.trim().length??0)>=4);
 useEffect(()=>{onChange(accepted&&ready&&issues.length?{confirmed:true,sourceKey:strategySourceKey(strategy.sources),meaningKey:strategyMeaningKey(spec,strategy),resolutions:issues.map(i=>({issueId:i.id,action:i.sourceId?'exclude':notes[i.id].action,note:notes[i.id].note.trim()}))}:null);},[accepted,ready,notes,key,onChange]);
 if(!issues.length)return <p>{t('材料已匹配。请核对实际规则与风控，语法匹配不代表策略有效。','All clauses matched. Check the rules and risk limits. A match does not establish performance.')}</p>;
 return <section className="deep-callout" aria-label={t("逐项处理材料问题","Resolve source issues")}><h3>{t("逐项处理材料问题","Resolve source issues")}</h3><p>{t('未读取或部分读取的来源只能排除。要补齐，请用完整材料重新创建。其他条件可以改写或排除，依据与规则一起保存。','Incomplete sources must be excluded. Recreate from the full source to include them. Rewrite or exclude other conditions. Your reasons are saved with the rules.')}</p>{issues.map(issue=>{const value=notes[issue.id]??{action:issue.sourceId?'exclude' as const:'rewrite' as const,note:''};return <fieldset key={issue.id}><legend>{issueText(issue,t)}</legend><select aria-label={t(`处理 ${issue.id}`,`Resolve ${issue.id}`)} value={value.action} disabled={!!issue.sourceId} onChange={e=>{setAccepted(false);setNotes({...notes,[issue.id]:{...value,action:e.target.value as 'rewrite'|'exclude'}});}}><option value="rewrite">{t('已改写为当前可执行规则','Rewritten as a supported rule')}</option><option value="exclude">{t('明确排除此内容','Exclude this condition')}</option></select><label>{t('处理依据（至少4字）','Reason (at least 4 characters)')}<textarea aria-label={t(`处理依据 ${issue.id}`,`Reason ${issue.id}`)} rows={2} maxLength={500} value={value.note} onChange={e=>{setAccepted(false);setNotes({...notes,[issue.id]:{...value,note:e.target.value}});}}/></label></fieldset>;})}<label className="deep-checkbox"><input type="checkbox" checked={accepted} disabled={!ready} onChange={e=>setAccepted(e.target.checked)}/>{t('我已逐项核对并确认改写或排除，未将未读取的内容计入。','I reviewed the changes and exclusions. Unread sources are excluded.')}</label><button type="button" className="button small" disabled={!accepted||!ready} onClick={onResolved}>{t('将问题标为已处理','Mark issues resolved')}</button></section>;
}
