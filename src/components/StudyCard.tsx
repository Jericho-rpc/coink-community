import {QuoteInvitation} from './QuoteInvitation';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ChevronDown,Crosshair,ExternalLink,Settings2,ScanLine,ChartNoAxesCombined,PenLine,Bookmark,MessagesSquare,GitCompareArrows} from 'lucide-react';
import {agentTurnLimit,factGroups,researchFocus,studyEffort,toolLabels,type StudyEffort,type StudyPreferences,type Fact,type MarketStudy,type StudyFocus} from '../../shared/market-study';
import {roleNames} from '../../shared/desk-review';
import {storyPath} from '../../shared/wire';
import {currentTimeDisplay} from '../../shared/market-time';
import {researchNotice} from '../../shared/research-output';
import {archiveCredit,archiveLink,levelKinds,tapeKinds} from '../../shared/study-archive';
import {levelStatus} from '../../shared/archive-facts';
import {tradeQuality} from '../../shared/study-quality';
import {useText} from '../language';
import {send} from '../api';
import {StudyAnswer,StudyStream,type StudyTrace} from './StudyStream';
import {StudyDocument} from './StudyDocument';
import {StudyValue} from './StudyValue';
import './StudyCard.css';

export type StudyChoice={id:string;origin:string;model:string;available:boolean;effort?:boolean};
const effortLabels={off:['关闭','Off'],low:['低','Low'],high:['高','High'],max:['最高','Max']} as const;
function studyClock(timeZone:string,locale:string){
  const day=new Intl.DateTimeFormat(locale,{timeZone,day:'2-digit',month:'2-digit',year:'numeric'});
  const time=new Intl.DateTimeFormat(locale,{timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  return {date:day.format,at:(ms:number,withDay=false)=>(withDay?day.format(ms)+' ':'')+time.format(ms)};
}
export function marketLabel(id:string){
  const [venue,...symbol]=id.split(':');
  if(!symbol.length)return id;
  const names:Record<string,string>={okx:'OKX',htx:'HTX',kucoin:'KuCoin',gate:'Gate.io',gateio:'Gate.io'};
  const exchange=venue.replace(/spot$/,'');
  return `${names[exchange]??exchange.charAt(0).toUpperCase()+exchange.slice(1)} · ${symbol.join(':')}`;
}
const num=(n:number)=>n.toLocaleString('en-US',{maximumSignificantDigits:6});
export function StudyControls(p:{compact?:boolean;busy:boolean;unavailable:boolean;choices:StudyChoice[];
  drawing:boolean;onDraw:()=>void;defaultEffort?:StudyEffort;mainLabel:string;mainEffort:boolean;canStream:boolean;preferences:StudyPreferences;onPreferences:(r:StudyPreferences)=>void;
  picking:boolean;pick:()=>void;clear:()=>void;selection?:string;check:(metric?:import('../../shared/market-study').StudyRequest['verify'])=>void;handleViews:boolean;onViews:()=>void}){
  const t=useText();const [expanded,toggle]=useState(false);
  const [verify,metric]=useState<import('../../shared/market-study').StudyRequest['verify']>();
  const {modelId,effort=p.defaultEffort??'off'}=p.preferences;
  const selected=modelId?p.choices.find(m=>m.id===modelId):undefined;
  const supports=(id?:string)=>id?p.choices.some(m=>m.id===id&&m.effort):p.mainEffort;
  const useEffort=p.canStream&&supports(modelId);
  const label=(value:StudyEffort)=>t(effortLabels[value][0],effortLabels[value][1]);
  const modelOptions=(id?:string)=><>
    {p.choices.map(m=><option key={m.id} value={m.id} disabled={!m.available}>{m.model} · {m.origin}</option>)}
    {id&&!p.choices.some(m=>m.id===id)&&<option value={id} disabled>{t('配置不可用','Unavailable')}</option>}
  </>;
  const [mode,setMode]=useState<'tools'|'model'>('model');
  const trigger=useRef<HTMLButtonElement>(null),modelTrigger=useRef<HTMLButtonElement>(null),controls=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!p.compact||!expanded)return;
    const dismiss=(event:Event)=>{if(event.target instanceof Node&&!controls.current?.contains(event.target))toggle(false)};
    document.addEventListener('pointerdown',dismiss,true);
    return()=>document.removeEventListener('pointerdown',dismiss,true);
  },[expanded,p.compact]);
  const open=(next:typeof mode)=>{setMode(next);toggle(!expanded||next!==mode)};
  const name=selected?.model??(modelId?t('配置不可用','Unavailable'):p.mainLabel);
  const tools=<div className="study-mode">
      <button type="button" disabled={p.busy} onClick={()=>{if(p.compact)toggle(false);p.check(verify)}}><ChartNoAxesCombined size={14}/>{t('核对数据','Evidence')}</button>
      <button type="button" className={p.picking?'study-picking':''} disabled={p.busy} aria-pressed={p.picking} onClick={()=>{if(p.compact)toggle(false);p.pick()}}><ScanLine size={14}/>{p.picking?t('取消','Cancel'):t('选 K 线','Select bars')}</button>
      <button type="button" disabled={p.busy} onClick={()=>{if(p.compact)toggle(false);p.onDraw()}} aria-pressed={p.drawing}><PenLine size={13}/>{p.drawing?t('退出画图','Exit draw'):t('画图','Draw')}</button>
      {!p.compact&&<button type="button" disabled={p.busy} aria-expanded={expanded} aria-label={t('研究模型与工具','Research models and tools')} onClick={()=>toggle(!expanded)}><Settings2 size={15}/></button>}
    </div>;
  return <div ref={controls} className="study-controls" onKeyDown={e=>{if(p.compact&&expanded&&e.key==='Escape'){e.stopPropagation();toggle(false);(mode==='model'?modelTrigger:trigger).current?.focus()}}}>
    {!p.compact?tools:<>
      <button ref={trigger} type="button" className="rd-tools" title={t('研究工具','Research tools')} aria-label={t('研究工具','Research tools')} aria-expanded={expanded&&mode==='tools'} onClick={()=>open('tools')}><Settings2 size={16}/><span>{t('工具','Tools')}</span></button>
      <button ref={modelTrigger} type="button" className="rd-model" title={name} aria-label={t('研究模型与思考强度','Model and effort')+' · '+name} aria-expanded={expanded&&mode==='model'} onClick={()=>open('model')}><span>{name}</span>{useEffort&&<small>{t('思考','Thinking')} · {label(effort)}</small>}<ChevronDown size={13}/></button>
      {p.drawing&&<button className="rd-context-action" disabled={p.busy} onClick={p.onDraw}>{t('退出画图','Exit draw')}</button>}
    </>}
    {verify&&!expanded&&<button type="button" onClick={()=>metric(undefined)}>{t('附加核对','Also check')} · {verify} ×</button>}
    {p.picking&&p.compact&&<button className="rd-context-action" onClick={p.pick}>{t('取消选取','Cancel selection')}</button>}
    {p.picking&&<small>{t('在图表上点选或拖选 · Esc 取消','Click or drag on the chart · Esc to cancel')}</small>}
    {!!p.selection&&<button className="study-selection" onClick={p.clear}>{p.selection} ×</button>}
    {!p.compact&&p.canStream&&!expanded&&(modelId||useEffort||p.unavailable)&&<button type="button" className="study-model-summary" disabled={p.busy} onClick={()=>toggle(true)}>
      <span>{selected?.model??(modelId?t('配置不可用','Unavailable'):p.mainLabel)}</span>
      {useEffort&&<span>{t('思考','Thinking')} · {label(effort)}</span>}<ChevronDown size={12}/>
    </button>}
    {expanded&&<div className="study-config">
      {p.compact&&<div className="rd-config-title"><strong>{mode==='tools'?t('研究工具','Research tools'):t('模型与思考强度','Model and effort')}</strong><button type="button" onClick={()=>toggle(false)}>{t('完成','Done')}</button></div>}
      {p.compact&&mode==='tools'&&tools}
      {(!p.compact||mode==='tools')&&
      <label>{t('核对数据 · 可选历史','Evidence · optional history')}<select disabled={p.busy} value={verify??''} onChange={e=>metric(e.target.value as typeof verify||undefined)}>
       <option value="">{t('当前快照','Current snapshot')}</option>
       {Object.entries({levels:'七天潜在强平',sizes:'订单六档',whale:'鲸鱼 VWAP',footprint:'足迹',bands:'强平价位区间',prints:'大单',forced:'实际爆仓',absorption:'吸收',absorptionProfile:'吸收分布',iceberg:'冰山候选',book:'历史盘口',heat:'热力图',oiProfile:'持仓分布',funding:'资金费率',ratio:'多空比',coverage:'缺口',recover:'回补缺口',candles:'K 线',oi:'持仓量'}).map(([k,v])=><option key={k} value={k}>{t(v,k)}</option>)}
      </select></label>}
      {(!p.compact||mode==='model')&&<>
        {!p.canStream&&<small>{name} · {t('可在研究记录下方的模型设置中管理','Manage under Model settings in the sidebar')}</small>}
        {p.canStream&&<label>{t('研究模型','Research model')}<select value={modelId??''} disabled={p.busy} onChange={e=>p.onPreferences({...p.preferences,modelId:e.target.value||undefined,fallbackId:undefined})}>
          <option value="">{p.mainLabel}</option>{modelOptions(modelId)}
        </select></label>}
        {p.canStream&&p.choices.some(m=>m.available&&m.id!==modelId)&&<label>{t('故障备用模型','Fallback model')}<select disabled={p.busy} value={p.preferences.fallbackId??''} onChange={e=>p.onPreferences({...p.preferences,fallbackId:e.target.value||undefined})}>
          <option value="">{t('关闭','Off')}</option>
          {p.choices.filter(m=>m.available&&m.id!==modelId).map(m=><option key={m.id} value={m.id}>{m.model} · {m.origin}</option>)}
        </select></label>}
        {p.preferences.fallbackId&&<small>{t('超时或服务故障时向备用服务发送本次研究，最多切换一次，可能另计费用。','If the service fails, this study can be sent to the backup once. Additional charges may apply.')}</small>}
        {useEffort&&<label>{t('DeepSeek 思考强度','DeepSeek effort')}<select value={effort} disabled={p.busy} onChange={e=>p.onPreferences({...p.preferences,effort:studyEffort.parse(e.target.value)})}>
          {studyEffort.options.map(v=><option key={v} value={v}>{label(v)}</option>)}
        </select></label>}
        <small>{t(`单模型调查 · 最多 ${agentTurnLimit} 次调用`,`Single model · up to ${agentTurnLimit} calls`)}</small>
      {!p.compact&&<small>{t('多智能体 · 待开发','Multi-agent · Planned')}</small>}
      </>}
      {(!p.compact||mode==='tools')&&<button onClick={()=>{if(p.compact)toggle(false);p.onViews()}} aria-pressed={p.handleViews}>{t('绘图与个人资料选项','Drawing & personal context')}</button>}
    </div>}
  </div>;
}

function StudyReplay({study:s}:{study:MarketStudy}){
  const t=useText(),[index,pick]=useState(0);
  const [checks,setChecks]=useState<{round:number;errors:string[]}[]|null>(),[checking,setChecking]=useState(false);
  const recheck=async()=>{
    setChecking(true);
    try{const result=await send(`/study/${s.requestId}/recheck`,{});setChecks(result.requestId===s.requestId&&Array.isArray(result.checks)?result.checks:null);}
    catch{setChecks(null);}finally{setChecking(false);}
  };
  const a=s.audit,step=a?.turns[index];if(!a||!step)return null;
  const cost=a.turns.every(v=>v.costCny!=null)?a.turns.reduce((sum,v)=>sum+v.costCny!,0):undefined;
  const labels={query:t('查证','Query'),repair:t('纠错','Repair'),partial:t('部分结果','Partial'),answer:t('回答','Answer'),failed:t('失败','Failed'),switch:t('切换模型','Fallback'),missing:t('缺少依据','Insufficient')};
  const prompt=a.system+(step.round===(s.mode==='agent'?agentTurnLimit:1)?a.finalSuffix:'')+'\n'+a.boundary;
  return <details className="study-replay"><summary>{t('调查回放','Investigation replay')} · {a.turns.length} {cost==null?t('费用未知','Cost unknown'):`≈ ¥${cost.toFixed(5)}`}</summary>
    <div>{a.turns.map((turn,i)=><button type="button" key={i} aria-pressed={i===index} onClick={()=>pick(i)}>{turn.round} · {labels[turn.state]}</button>)}</div>
    <small>{step.model} · {step.duration} ms · {step.inputTokens??'—'} → {step.outputTokens??'—'} tokens {step.costCny!=null&&` · ≈ ¥${step.costCny.toFixed(5)}`}</small>
    {step.errors?.map((e,i)=><small key={i}>{e}</small>)}
    {step.tools.map((tool,i)=><details key={i}><summary>{t('查询','Query')} {i+1} · {tool.duration} ms</summary><pre>{tool.result}</pre></details>)}
    <details><summary>{t('业务提示词','Prompt')}</summary><pre>{prompt}</pre></details>
    <details><summary>{t('本轮输入','Input')}</summary><pre>{step.input}</pre></details>
    {step.reply&&<details><summary>{t('模型原始返回 · 未核验','Raw output · unverified')}</summary><pre>{step.reply}</pre></details>}
    {s.mode==='agent'&&<button type="button" disabled={checking} onClick={recheck}>{t('按当前规则复核 · 不调用模型','Recheck saved answers · no model')}</button>}
    {checks===null&&<small>{t('复核失败','Recheck unavailable')}</small>}
    {checks?.length===0&&<small>{t('没有可复核的回答','No answers to check')}</small>}
    {checks?.map(c=><small key={c.round}>{t('第','Round ')}{c.round}{t(' 轮','')} · {c.errors.join(' / ')||t('通过','Passed')}</small>)}
  </details>;
}
export function StudyCard({study:s,busy,locate,follow,compare,previous,trace}:{study:MarketStudy;trace?:StudyTrace;busy:boolean;locate:(f:StudyFocus)=>void;
  follow:()=>void;compare:()=>void;previous?:MarketStudy}){
  const t=useText();const [tab,setTab]=useState<Fact['group']|'overview'|'timeline'>('overview');
  const [page,setPage]=useState(0),evidence=useRef<HTMLDivElement>(null);
  const [selected,select]=useState<string>();
  // Measure the normal flow, not the sticky controls: their top stays zero while
  // reading lower rows. Only move this conversation, never the whole workspace.
  const revealPage=()=>{
    const section=evidence.current,scroll=section?.closest('.chat-scroll');
    if(!section||!scroll)return;
    const offset=section.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
    if(offset<0||offset>scroll.clientHeight*.35)scroll.scrollBy({top:offset-6,behavior:'instant'});
  };
  const navigating=useRef(false);
  useLayoutEffect(()=>{
    if(navigating.current)revealPage();
    if(selected){
      const section=evidence.current,scroll=section?.closest('.chat-scroll');
      const row=section?.querySelector('.study-row.is-target'),nav=section?.querySelector('.study-nav');
      if(row&&scroll&&nav&&row.getBoundingClientRect().bottom>scroll.getBoundingClientRect().bottom)
        scroll.scrollBy({top:row.getBoundingClientRect().top-scroll.getBoundingClientRect().top-nav.clientHeight-6,behavior:'instant'});
    }
    navigating.current=false;
  },[tab,page,selected]);
  const show=(next:typeof tab,index=0,target?:string)=>{
    select(target);
    if(next===tab&&index===page&&target===selected){revealPage();return;}
    navigating.current=true;
    setTab(next);setPage(index);
  };
  const [report,setReport]=useState<'pending'|'saved'|'error'>();
  const archive=async()=>{
    if(report==='pending'||report==='saved')return;
    setReport('pending');
    try{const saved=await send(`/study/${s.requestId}/report`,{});setReport(saved.requestId===s.requestId&&saved.id?'saved':'error');}
    catch{setReport('error');}
  };
  const head=s.seats.find(r=>r.role==='lead')?.opinion,challenge=s.seats.find(r=>r.role==='challenge')?.opinion;
  const ready=s.seats.filter(r=>r.opinion),sent=s.seats.filter(r=>r.sent);
  const active=s.seats.filter(r=>r.skipped!=='scope'),omitted=s.seats.reduce((n,r)=>n+(r.omitted??0),0);
  const {locale}=currentTimeDisplay();
  const {date,at}=useMemo(()=>studyClock(s.zone,locale),[s.zone,locale]);
  const fact=(id:string|null|undefined)=>s.facts.find(f=>f.id===id);
  const counter=fact(head?.counter),watch=fact(head?.watch);
  const names={structure:t('结构','Price'),flow:t('成交','Flow'),derivatives:t('合约','Perps'),book:t('盘口','Book'),news:t('消息','News'),change:t('变化','Changes')};
  const status={missing:t('缺失','Missing'),partial:t('部分','Partial'),full:t('完整','Full')};
  const states={ready:t('完成','Done'),invalid:t('未通过核对','Invalid'),missing:t('缺数据','No data'),stopped:t('未执行','Skipped'),failed:t('未完成','Failed')};
  const issues={length:t('达到输出上限','Output limit reached'),interrupted:t('传输中断','Stream interrupted'),timeout:t('请求超时','Request timed out'),
    budget:t('调查受限，已停止继续调用','Investigation stopped at a limit'),busy:t('模型队列繁忙','Model queue busy'),input:t('证据超出输入容量','Evidence exceeds input capacity'),unavailable:t('模型服务未启用或不可用','Model disabled or unavailable'),
    format:t('回答格式不完整','Invalid reply format'),references:t('引用编号无效','Invalid citations'),bias:t('方向与引用不符','Unsupported direction'),
    counter:t('缺少对应反证','Missing counterevidence'),watch:t('观察价位缺少依据','Unverified watch level'),wording:t('含未经核对的数值或断言','Unverified quantities or claims'),support:t('描述与引用不符','Evidence mismatch')};
  const issue=s.seats.find(r=>r.role==='lead')?.issue??(!head?s.seats.find(r=>r.issue)?.issue:undefined);
  const marks=researchFocus(s);
  const reviewLabel=s.mode==='agent'?t('单模型调查','Single model'):s.mode==='quick'?t('快速分析','Quick')
    :!head?t('研究未完成','Review incomplete')
    :ready.length!==active.length?t('部分完成','Partial review')
    :s.crossChecked?t('多模型交叉核查','Multi-model review')
    :new Set(ready.map(r=>r.model)).size===1?t('单模型 · 按需研究','Single model · Selected roles'):t('模型未核实','Models unverified');
  const bias={bullish:t('偏多','Bullish'),bearish:t('偏空','Bearish'),mixed:t('分歧','Mixed'),unclear:t('暂不明确','Inconclusive')};
  const own=s.facts.filter(f=>f.market===s.market.id&&f.coverage!=='missing');
  const ranges=own.filter(f=>f.metric?.startsWith('range:')).sort((a,b)=>a.to-a.from-(b.to-b.from));
  const aggregates=s.facts.filter(f=>f.members);
  const primary=s.lookups?.filter(q=>s.mode==='agent'||q.by==='auto')??[];
  const focused=primary.length>0&&primary.length<=3;
  const bookOnly=focused&&primary.every(q=>q.tool==='depth'||q.tool==='walls');
  const newsOnly=focused&&primary.every(q=>q.tool==='news'||q.tool==='sources');
  const title=s.event?t('异动调查','Event review'):bookOnly?t('盘口调查','Order book'):newsOnly?t('消息核对','News check'):t('市场结构','Market structure');
  const prioritized=focused?primary.flatMap(q=>q.refs.slice(0,2)).map(fact):[];
  const highlights=[...new Set([
    ...prioritized,own.find(f=>f.group==='change'),own.find(f=>f.metric===(s.event?'event':'last')),
    ...head?.refs.map(fact)??[],own.find(f=>f.metric==='break'),own.find(f=>f.metric==='anchor'),own.find(f=>f.metric==='anchor-flow'),
    own.find(f=>!s.event&&f.metric===`close:${s.tf}`),
    ...(['flow','derivatives','book'] as const).map(g=>own.find(f=>f.group===g)),
    own.findLast(f=>f.group==='news'&&f.relation==='before'&&s.from-f.from<=3600000)].filter((f):f is Fact=>!!f))];
  const move=(f:Fact)=>locate({market:s.market.id,interval:s.tf,from:f.from,to:f.to,price:f.market===s.market.id?f.price:undefined,
    label:`${f.id} · ${f.market!==s.market.id?t('仅对时','Time only')+' · ':''}${f.label}`.slice(0,58)});
  const row=(f:Fact)=><div key={f.id} className={'study-row '+f.tone+' '+f.coverage+(f.group==='news'?' has-story':'')+(selected===f.id?' is-target':'')}>
    <button className="study-field" disabled={f.coverage==='missing'||busy} onClick={()=>move(f)}>
      <span><i/>{f.label}<small>{f.coverage==='full'?'':status[f.coverage]} {f.coverage!=='missing'&&<Crosshair size={12}/>}</small></span>
      <b title={f.value}><StudyValue fact={f} compact/></b>
      <small>{!f.members&&f.market!==s.market.id&&<span>{marketLabel(f.market)}</span>}{at(f.from,f.group==='news'||f.group==='change'||date(f.from)!==date(s.to))} {f.to-f.from>1000&&'– '+at(f.to,date(f.from)!==date(f.to))}</small>
    </button>
    {!!f.members?.length&&<details><summary>{t('计入的市场','Included markets')}</summary><small>{f.members.join(' · ')}</small></details>}
    {f.story&&<a href={storyPath(f.story)} target="_blank" rel="noopener noreferrer">{f.relation==='after'?t('事后报道','After event'):f.relation==='during'?t('同期报道','During event'):t('此前报道','Before event')} <ExternalLink size={12}/></a>}
  </div>;
  const unavailable=s.facts.filter(f=>f.coverage==='missing');
  const mainFacts=highlights.filter(f=>!f.members);
  const groupRows=(group:typeof tab)=>s.facts.filter(f=>f.group===group).sort((a,b)=>Number(!!b.members)-Number(!!a.members)||Number(a.coverage==='missing')-Number(b.coverage==='missing')||(group==='news'?a.from-b.from:Number(b.market===s.market.id)-Number(a.market===s.market.id)));
  const rows=groupRows(tab);
  const pageSize=tab==='news'?3:6, pages=Math.ceil(rows.length/pageSize);
  const inspect=(f:Fact)=>{
    const index=groupRows(f.group).indexOf(f);
    show(f.group,Math.floor(index/(f.group==='news'?3:6)),f.id);
    if(f.coverage!=='missing')move(f);
  };
  const links=(refs:string[])=><div className="study-links">{refs.map(id=>{
    const f=fact(id);return f&&<button key={id} disabled={busy} title={`${f.members?f.label:marketLabel(f.market)} · ${f.value}`} onClick={()=>inspect(f)}><Crosshair size={11}/>{id} · {f.market!==s.market.id&&!f.members?`${marketLabel(f.market).split(' · ')[0]} · `:''}{f.label}</button>;
  })}</div>;
  const renderAnswer=(answer:NonNullable<typeof head>)=>answer.blocks?<StudyDocument blocks={answer.blocks} facts={s.facts} zone={s.zone} busy={busy} inspect={inspect}/>:answer.claims?.length?<div className="study-claims">{answer.claims.map((c,i)=><div key={i} data-kind={c.kind}>
    <p>{c.kind!=='interpretation'&&<strong>{c.kind==='hypothesis'?t('推测','Hypothesis'):c.kind==='counter'?t('反证','Countercase'):t('局限','Limit')} · </strong>}{c.text}</p>{links(c.refs)}
  </div>)}</div>:<StudyAnswer text={answer.explanation}/>;
  const covered=s.venues.filter(v=>v.bins.some(b=>b.buy+b.sell>0)).length;
  return <section className="study-card">
    <header><span>{head?.blocks?t('市场研究','Research'):title} · {s.tf}</span>{s.mode!=='local'&&!head?.blocks&&!(head&&(bookOnly||newsOnly))&&<b data-bias={head?.bias}>{head?.bias?bias[head.bias]:t('无综合结论','No synthesis')}</b>}</header>
    <div className="study-meta"><span>{marketLabel(s.market.id)} · {s.market.kind==='spot'?t('现货','Spot'):t('永续','Perp')}</span><span>{t('成交样本','Markets')} {covered}/{s.venues.length}</span></div>
    <small className="study-window">{!s.event&&t('成交窗 · ','Trades · ')}{at(s.from,true)} – {at(s.to,date(s.from)!==date(s.to))} <span>{s.zone}</span></small>
    {(s.archive?.hosted||s.facts.some(f=>f.metric==='inspect:bands'||f.metric==='inspect:heat'))&&<a href={archiveLink} target="_blank" rel="noreferrer" style={{fontSize:12,textDecoration:'underline',color:'inherit'}}>{archiveCredit}</a>}
 {s.offer&&<QuoteInvitation key={s.requestId} id={s.requestId} offer={s.offer}/>}
    {s.archive&&<details className="study-replay"><summary>{t('历史覆盖','Historical coverage')} · {levelStatus(s.archive.levels.state,s.language==='zh')}</summary>
      {levelKinds.map((k,i)=>{const rows=s.archive!.levels[k];return <small key={k}>{[t('潜在强平','Potential liquidations'),t('止损','Stops'),t('止盈','Take profits')][i]} · {rows.length?`${at(rows[0].at,true)} – ${at(rows.at(-1)!.at,true)} · ${rows.length} ${t('个样本','samples')}`:'—'}</small>})}
      {tapeKinds.map((k,i)=>{
        if(k==='heatmap')return <small key={k}>{t('历史热力图','Historical heatmap')} · {s.archive!.heatmap?.length||'—'} {t('个区间','windows')}</small>;
        const ms=s.archive!.markets.filter(m=>m.hours.some(h=>!!h[k]));
        const total=k==='profile'?1:['flow','large','depth'].includes(k)?s.venues.length:s.venues.filter(v=>v.market.kind==='perpetual').length;
        return <small key={k}>{[t('成交','Trades'),t('已报强平','Reported liquidations'),t('大单','Large prints'),t('持仓','OI'),t('盘口','Depth'),t('费率','Funding'),t('成交量分布','Volume profile'),t('多头账户','Long accounts'),t('活跃多头账户','Active long accounts'),t('大户账户','Top accounts'),t('大户仓位','Top positions')][i]} · {total?`${ms.length}/${total}`:'—'} {t('个市场有样本','markets with samples')}</small>;
      })}
    </details>}
    {trace&&<StudyStream trace={trace}/>}
    {s.audit?.switched&&<small className="study-warning">{t('已切换备用模型','Fallback used')} · {s.seats[0]?.model}</small>}
    {s.audit?.partial&&<div className="study-warning" role="status"><b>{head?t('部分回答','Partial answer'):t('依据不足','Insufficient evidence')}</b>{s.audit.gaps.map((g,i)=><small key={i}>{g}</small>)}</div>}
    {s.parent&&<small>{t('沿用原快照','Original snapshot')} · {at(s.observed,true)}</small>}
    {focused&&primary.some(q=>q.state==='missing')&&<small className="study-warning">{t('无可用依据','No evidence')} · {primary.filter(q=>q.state==='missing').map(q=>t(...toolLabels[q.tool])).join(' / ')}</small>}
    {head&&renderAnswer(head)}
    {head?.blocks&&!head.refs.length&&<small className="study-warning">{t('模型回答未附数据引用','No market references attached')}</small>}
    {marks&&<button type="button" disabled={busy} onClick={()=>locate(marks)}><PenLine size={13}/>{t('查看标注','Show annotations')} · {marks.overlay?.length}</button>}
    {s.mode==='agent'&&s.seats[0]?.state==='missing'&&<small className="study-warning">{t('已查资料不足以判断','Insufficient evidence to conclude')}</small>}
    {!head&&ready.length>0&&<details><summary>{t('已核对的分项','Verified findings')} · {ready.length}</summary>{ready.map(r=><div key={r.role}><b>{t(roleNames[r.role][0],roleNames[r.role][1])}</b>{renderAnswer(r.opinion!)}</div>)}</details>}
    {omitted>0&&<small>{t(`已排除 ${omitted} 条未核实判断`,`${omitted} unverified claims excluded`)}</small>}
    {issue&&<p role="status">{issues[issue]} · {t('仅保留可核对的行情依据','Showing verified evidence only')}</p>}
    {s.mode!=='local'&&<small>{researchNotice(s.language==='zh')}</small>}
    {s.audit&&<StudyReplay study={s}/>}
    <details className="study-replay"><summary>{t('数据质量','Data quality')} · {s.venues.length}</summary>{s.venues.map(v=>{
      const q=tradeQuality(s,v),names={full:t('完整','Full'),partial:t('部分','Partial'),offline:t('断流','Offline'),sample:t('抽样','Sample'),missing:t('缺失','Missing'),stale:t('过期','Stale')};
      return <small key={v.market.id}>{marketLabel(v.market.id)} · {q.collateral==='spot'?t('现货','Spot'):q.collateral==='unknown'?t('永续','Perp'):q.collateral+' '+t('本位','margin')} · {names[q.state]} · {q.coveredMs/1000}/{q.windowMs/1000}s</small>;
    })}</details>
    {!!s.lookups?.length&&<details className="study-checks"><summary>{t('查证记录','Checks')} · {s.lookups.length}<ChevronDown size={13}/></summary>
      {s.lookups.map((q,i)=><details key={i}><summary>
        <span>{t(...toolLabels[q.tool])}<small>{q.round?t(`第 ${q.round} 轮`,`Round ${q.round}`):q.by==='auto'?t('自动核对','Automatic'):t(roleNames[q.by][0],roleNames[q.by][1])+' · '+t('补查','Follow-up')}{q.market&&` · ${marketLabel(q.market)}`}{q.tf&&` · ${q.tf}`}{q.school&&` · ${q.school}`}</small></span>
        <span>{status[q.state]} · {q.refs.length}</span>
      </summary>{q.detail&&<small>{q.detail} UTC · {q.duration} ms</small>}{q.gaps?.map((gap,j)=><small key={j}>{gap}</small>)}{q.refs.length?links(q.refs):<small>{t('本次快照无可用依据','No usable evidence in this snapshot')}</small>}</details>)}
    </details>}
    <div className="study-evidence" ref={evidence}>
    <div className="study-nav">
    <div className="study-chips">
      <button aria-pressed={tab==='overview'} onClick={()=>show('overview')}>{t('概览','Overview')}</button>
      {factGroups.filter(g=>s.facts.some(f=>f.group===g)).map(g=><button key={g} aria-pressed={g===tab} onClick={()=>show(g)}>{names[g]}</button>)}
      <button aria-pressed={tab==='timeline'} onClick={()=>show('timeline')}>{t('时间线','Timeline')}</button>
    </div>
    {pages>1&&<div className="study-page">
      <button disabled={page===0} onClick={()=>show(tab,page-1)}>{t('上一页','Previous')}</button>
      <select aria-label={t('证据页码','Evidence page')} value={page} onChange={e=>show(tab,Number(e.target.value))}>
        {Array.from({length:pages},(_,i)=><option key={i} value={i}>{i+1} / {pages}</option>)}
      </select>
      <button disabled={page+1>=pages} onClick={()=>show(tab,page+1)}>{t('下一页','Next')}</button>
    </div>}
    </div>
    <div className="study-rows" key={tab}>
      {tab==='overview'?<>
        {!s.event&&(!focused||primary.some(q=>q.tool==='price'))&&ranges.length>0&&<div className="study-ranges">{ranges.map(f=><button key={f.id} className={f.tone} disabled={busy} onClick={()=>inspect(f)} title={f.label+' · '+f.value}>
          <small>{f.metric!.slice(6)}</small><b>{f.tone==='up'?t('抬升','Higher'):f.tone==='down'?t('下移','Lower'):t('交错','Mixed')}</b>
        </button>)}</div>}
        {(!focused||primary.some(q=>q.tool==='trades'||q.tool==='venues'))&&aggregates.length>0&&<div className="study-aggregates">{aggregates.map(f=><button key={f.id} disabled={busy} className={f.tone} onClick={()=>inspect(f)} title={f.value}>
          <small>{f.label}</small><b>{f.amount==null?t('无完整窗口','No full window'):`Δ ${num(f.amount)} USD`}</b>
        </button>)}</div>}
        {mainFacts.slice(0,3).map(row)}
        {mainFacts.length>3&&<details className="study-extra"><summary>{t('更多依据','More evidence')} · {mainFacts.length-3}<ChevronDown size={13}/></summary>{mainFacts.slice(3).map(row)}</details>}
        {challenge&&<p><strong>{t('反方观点','Countercase')}</strong> · {challenge.explanation}</p>}
        {counter&&!head?.refs.includes(counter.id)&&<><strong>{t('反证','Counterevidence')}</strong>{row(counter)}</>}
        {watch&&<><strong>{t('后续观察','Watch')}</strong>{row(watch)}</>}
        {s.event&&<small>{t('仅列可能解释，公开成交无法确认交易者身份或开平仓。','Public prints cannot identify traders or establish opening vs closing.')}</small>}
        {s.event&&primary.some(q=>q.tool==='news'&&q.state==='full')&&!own.some(f=>f.relation==='before'&&s.from-f.from<=3600000)&&<small>{t('已查资讯中，事发前一小时未找到相关报道。','No matching reports in the available feeds in the preceding hour.')}</small>}
        {!!unavailable.length&&<details><summary>{t('数据缺口','Gaps')} · {unavailable.length}</summary>{unavailable.map(row)}</details>}
      </>:tab==='timeline'?s.venues.map(v=>{
        let cvd=0;
        return <details key={v.market.id} className={v.online?'':'study-offline'} open={v.market.id===s.market.id}><summary>{marketLabel(v.market.id)} · {v.market.kind==='spot'?t('现货','Spot'):t('永续','Perp')} · {v.online?t('在线','Online'):t('离线','Offline')}</summary>
          <small>{v.sampled?t('仅逐笔样本','Print sample')+' · '+v.market.quote:t('分段成交 · USD','Buckets · USD')} · {t('累计差额仅计已记录量','CVD over recorded amounts only')}</small>
          {v.bins.map(b=>{cvd+=b.buy-b.sell;const full=b.covered===b.to-b.from;return <div className="study-bucket" key={b.from}>
            <span>{at(b.from)} · {b.recovered?t('含回补','Backfilled'):''} {full?`${num((b.buy+b.sell)*1000/b.covered)}/s`:status.partial}</span>
            <b><em>{num(b.buy)}</em> / <em>{num(b.sell)}</em></b>
            <small>Σ {num(b.buy+b.sell)} · Δ {num(b.buy-b.sell)} · CVD {num(cvd)}</small></div>})}
          {!v.bins.length&&<small>{status.missing}</small>}
        </details>;
      }):rows.slice(page*pageSize,(page+1)*pageSize).map(row)}
    </div>
    </div>
    {s.seats.length>0&&<details><summary>{reviewLabel} · {s.mode==='agent'?states[s.seats[0].state]:`${ready.length}/${active.length}`}<ChevronDown size={13}/></summary>
      {active.map(r=><div key={r.role} className="study-seat"><b>{s.mode==='agent'?t('市场研究','Market research'):t(roleNames[r.role][0],roleNames[r.role][1])} · {r.skipped==='dependency'?t('前序研究未完成','Prerequisite incomplete'):r.issue?issues[r.issue]:states[r.state]}</b>
        <small>{r.model}{r.reported&&r.model!==r.reported?' → '+r.reported:''}{r.effort&&` · ${t('思考','Thinking')} ${t(effortLabels[r.effort][0],effortLabels[r.effort][1])}`} · {r.sent?`${r.duration} ms · ${r.tokens??'—'} tokens`:t('未调用','Not sent')}</small>
        {r.firstMs!=null&&<small>{t('首段','First delta')} {r.firstMs} ms{r.answerMs!=null?` · ${t('正文','Answer')} ${r.answerMs} ms`:''}</small>}
        {(r.thinkingParts||r.answerParts)?<small>{t('流式接收','Stream')} · {t('思考','Thinking')} {num(r.thinkingParts??0)} {t('段','parts')} · {t('正文','Answer')} {num(r.answerParts??0)} {t('段','parts')}</small>:null}
        {r.inputTokens!=null&&<small>{t('输入','Input')} {num(r.inputTokens)}{r.cachedTokens!=null?` · ${t('命中缓存','Cached')} ${num(r.cachedTokens)}`:''} · {t('输出','Output')} {r.outputTokens??'—'}</small>}
        {r.opinion&&r.role!=='lead'&&renderAnswer(r.opinion)}{r.opinion&&!r.opinion.blocks&&!r.opinion.claims&&links(r.opinion.refs)}
      </div>)}
    </details>}
    <small>{s.chartRef===s.requestId?t('画线调用单独计量 · 研究调用','Drawing billed separately · Research calls'):t('模型调用','Calls')} {sent.reduce((n,r)=>n+(r.calls??1),0)} · {sent.some(r=>r.tokens==null)?t('用量未知','Usage unknown'):`${sent.reduce((a,b)=>a+(b.tokens??0),0)} tokens`}</small>
    <footer><button disabled={busy} onClick={()=>follow()}><MessagesSquare size={13}/>{t('追问','Follow up')}</button>
      <button disabled={busy} onClick={()=>compare()}><GitCompareArrows size={13}/>{t('对比现在','Compare now')}</button>
      <button disabled={busy} onClick={()=>locate({market:s.market.id,interval:s.tf,from:s.from,to:s.to})}><Crosshair size={13}/>{t('定位图表','Locate')}</button>
      <button disabled={busy||report==='pending'||report==='saved'} onClick={archive}><Bookmark size={13}/>{report==='pending'?'…':report==='saved'?t('已存入研究报告','In reports'):report==='error'?t('重试保存','Retry save'):t('存入研究报告','Save report')}</button></footer>
    {previous&&<small>{t('对照快照','Compared with')} · {at(previous.observed,true)}</small>}
  </section>;
}
