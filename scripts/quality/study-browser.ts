// Browser-only regression page. Build separately; never ship these samples in the terminal.
import {readOpinion} from '../../server/study-verification.ts';
import {runStudy,studyReport} from '../../server/study-review.ts';
import {projectResearch} from '../../shared/research-overlay.ts';
import {openStudyTools,allowedFact} from '../../server/study-tools.ts';
import {readStudyStream} from '../../server/study-stream.ts';
import {researchFocus,validStudy,type Fact,type MarketStudy} from '../../shared/market-study.ts';
import {questionWindow} from '../../shared/study-window.ts';
import {studyIntent} from '../../shared/study-intent.ts';
import {readResearchReport} from '../../src/research-responses.ts';
import {researchReportMarkdown} from '../../shared/research.ts';
import {renderStudyPreview} from './study-preview.tsx';

const from=Date.UTC(2026,11,15,10),to=from+60000;
const market={id:'binance:BTCUSDT',kind:'perpetual' as const,base:'BTC',quote:'USDT'};
const base:Fact={id:'f1',market:market.id,from,to,group:'flow',coverage:'full',label:'主动买 / 卖',value:'19,200 / 18,600 USD',metric:'delta:USD',amount:600,tone:'up'};
const facts:Fact[]=[base,
  {...base,id:'f2',metric:'pace',label:'等长窗',value:'200 → 100',change:-100,tone:'flat'},
  {...base,id:'f3',metric:'speed',label:'首末段',value:'10 → 20',change:10,tone:'flat'},
  {...base,id:'f4',metric:'obi',group:'book',label:'OBI',value:'0.1',amount:0.1,coverage:'partial'},
  {...base,id:'f5',metric:'oi',group:'derivatives',value:'100 → 90',change:-10,tone:'flat'},
  {...base,id:'f6',metric:'liq-timing',group:'derivatives',change:5,tone:'flat'},
  {...base,id:'f7',metric:'bidWall',group:'book',change:undefined,tone:'flat'},
  {...base,id:'f8',metric:'range:1h',group:'structure',tone:'down',label:'1h · 高低点下移'},
  {...base,id:'f9',group:'news',metric:undefined,tone:'flat',story:'event-7',relation:'during'},
  {...base,id:'f10',group:'news',metric:undefined,tone:'flat',story:'event-8',relation:'after',from:to+1,to:to+2},
];
function sample(question:string):MarketStudy{
  return {version:2,sessionId:crypto.randomUUID(),snapshotId:crypto.randomUUID(),requestId:crypto.randomUUID(),
    market,symbol:'BTCUSDT',tf:'1m',interval:'1m',event:false,mode:'agent',language:'zh',zone:'Asia/Shanghai',crossChecked:false,
    seats:[],from,to,observed:to+5000,question,facts:structuredClone(facts),series:[],venues:[{market,online:true,liquidations:[],large:[],
      bins:[{from,to:from+30000,covered:30000,recovered:false,buy:17000,sell:18000},{from:from+30000,to,covered:30000,recovered:false,buy:2200,sell:600}]}]};
}
const claim=(explanation:string,ref='f1')=>({kind:'interpretation',explanation,refs:[ref]});
const check=(text:string,id:string,rows=facts)=>readOpinion(JSON.stringify({claims:[claim(text,id)]}),'lead',rows);
const cases=new Map<string,boolean>();
const test=(title:string,ok:unknown)=>cases.set(title,!!ok);
// Deliberately fixed responses. These verify orchestration, not model accuracy.
type Input={facts:Fact[];tools:Record<string,string>;results:unknown[];round:number;remaining:number;schools:string[]};
async function simulate(reply:(input:Input)=>unknown,s=sample('我在看这段行情，帮我查清楚。')){
  const seen:Input[]=[],stop=new AbortController(),schools:string[]=[];
  let news=0;
  const request={version:2,language:'zh',roles:{},mode:s.mode} as Parameters<typeof runStudy>[1];
  const settings={provider:'openai-compatible',model:'offline'} as Parameters<typeof runStudy>[2];
  await runStudy(s,request,settings,stop.signal,()=>{},()=>{},async(_settings,_instructions,input,_signal,before,usage)=>{
    before();const parsed=JSON.parse(input);seen.push(parsed);usage(12,'offline',{inputTokens:9,outputTokens:3});
    return JSON.stringify(reply(parsed));
  },false,undefined,{loadNews:async()=>{news++;},loadSchool:(_target,method)=>{schools.push(method);}});
  return {s,seen,news,schools};
}
async function run(){
  cases.clear();
  const s=sample('只核对盘口和挂单变化');
  const broad=await simulate(i=>!i.facts.length?{queries:[{tool:'depth'}]}:i.facts.some(f=>f.metric==='obi')&&!i.facts.some(f=>f.metric==='delta:USD')?{queries:[{tool:'trades'}]}:{claims:[claim('主动买入高于主动卖出')]});
  const alt=await simulate(i=>!i.facts.length?{queries:[{tool:'news'}]}:{insufficient:true});
  test('同一问题，首轮仅目录，模型可选盘口或消息，未查消息不请求',broad.seen[0].facts.length===0&&Object.keys(broad.seen[0].tools).length===16&&broad.seen[1].facts.every(f=>f.group==='book')&&broad.news===0&&alt.news===1&&alt.s.lookups?.[0].tool==='news');
  test('盘口返回后选择成交，再提交判断；一个模型三次调用、累计用量',broad.seen.length===3&&broad.s.seats.length===1&&broad.s.seats[0].state==='ready'&&broad.s.seats[0].calls===3&&broad.s.seats[0].tokens===36&&broad.s.seats[0].outputTokens===9&&validStudy(broad.s,broad.s.sessionId));
  const narrow=await simulate(i=>i.round===1?{queries:[{tool:'trades'}]}:{claims:[claim('持仓量回落','f5')]});
  test('快照里存在但没查过的依据不能引用；只标记失效来源，不丢原话',narrow.s.seats[0].opinion?.blocks?.[0].unresolved===1&&!narrow.s.seats[0].opinion.refs.length&&narrow.s.seats[0].opinion.explanation==='持仓量回落');
  const free=await simulate(()=>({blocks:[{type:'text',text:'你指的是今天 19:00，还是昨天同一时间？'}]}));
  test('单句澄清无需凑引用、选多空或强制查行情',free.seen.length===1&&!free.s.lookups?.length&&free.s.seats[0].opinion?.blocks?.length===1&&!free.s.seats[0].opinion.bias&&validStudy(free.s,free.s.sessionId));
  const wide=sample('逐一列出依据');
  wide.facts=Array.from({length:16},(_,i)=>({...base,id:`f${i+1}`}));
  const many=await simulate(i=>i.round===1?{queries:[{tool:'trades',take:16}]}:{blocks:[{type:'table',refs:i.facts.map(f=>f.id)},...Array.from({length:11},(_,j)=>({type:'text',text:`第 ${j+1} 段：这是我的理解。`}))]},wide);
  const long=many.s.seats[0].opinion!;
  test('12 个组件、单块 16 个引用不截断；保存时核对全部关联',long.blocks?.length===12&&long.refs.length===16&&long.explanation.includes('第 11 段')&&validStudy(wide,wide.sessionId));
  const longReport=studyReport(wide),restored=readResearchReport({report:longReport},longReport.id);
  test('研究报告回看与 Markdown 导出保留最后组件和全部引用',restored.draft.presentation?.blocks.length===12&&restored.draft.presentation.facts.length===16&&researchReportMarkdown(restored).includes('第 11 段'));
  const tampered=structuredClone(longReport);tampered.draft.presentation!.facts[0].value='伪造的行情';
  let refused=false;try{readResearchReport({report:tampered},tampered.id);}catch{refused=true;}
  test('报告组件不能用改写的数值冒充原始依据',refused);
  const mismatched=await simulate(i=>i.round===1?{queries:[{tool:'trades'}]}:{blocks:[{type:'text',text:'卖方占优，我仍认为中期偏多。',refs:['f1']}]});
  test('成交描述与原值存在分歧时只提示对照，保留观点原文',mismatched.s.seats[0].opinion?.blocks?.[0].compareFlow&&mismatched.s.seats[0].opinion?.explanation.includes('我仍认为中期偏多'));
  const lazy=await simulate(i=>i.round===1?{queries:[{tool:'drawings',school:'ICT-SMC'}]}:{insufficient:true});
  test('按需选流派，未指定不运行流派计算',lazy.seen[0].schools.length===11&&lazy.schools.join()==='ICT-SMC'&&broad.schools.length===0);
  const max=await simulate(i=>({queries:[{tool:'trades',take:i.round}]}));
  test('第五次仍要求查询时停止，保留依据、不编造结论',max.seen.length===5&&max.s.seats[0].issue==='budget'&&max.s.lookups?.length===4&&validStudy(max.s,max.s.sessionId));
  const blank=sample('核对数据');blank.mode='local';
  test('核对数据零调用',!(await simulate(()=>{throw Error('unexpected');},blank)).seen.length&&!blank.seats.length);
  const outage=await simulate(i=>{if(i.round===1)return {queries:[{tool:'trades'}]};throw Error('provider unavailable');});
  test('查到成交后模型中断，保留证据，不用规则代答或画线',outage.seen.length===2&&outage.s.seats[0].state==='failed'&&!outage.s.seats[0].opinion&&!outage.s.marks?.length&&outage.s.lookups?.[0].refs.includes('f1'));
  const graph=sample('标出区间和趋势线');graph.series=[[from-60000,90,100,85,92,15],[from,92,120,91,115,20],[to,115,180,110,150,1]];
  const drawn=await simulate(i=>{
    if(i.round===1)return {queries:[{tool:'bars',tf:'1m',field:'high',take:2},{tool:'trades'}]};
    const [last,first]=i.facts.filter(f=>f.metric==='bar:1m:high').map(f=>f.id);
    return {claims:[claim('买方占优')],marks:[{kind:'trend',refs:[first,last]},{kind:'level',refs:[last]},{kind:'zone',refs:[first,last]},
      {kind:'level',refs:['f999']},{kind:'level',refs:[last],price:12345},{kind:'trend',refs:[first,'f998']}]};
  },graph);
  const focus=researchFocus(drawn.s),lines=projectResearch(focus,800,([at,price])=>({x:100+(at-from)/1000,y:200-price}));
  test('取已收盘的高点，拒绝任填价格和未知锚点，三种临时标注都可投影',validStudy(graph,graph.sessionId)&&lines.length===3&&lines[0].x1===40&&lines[0].y1===100&&lines[0].y2===80&&lines[1].x2===800&&lines[2].zone&&!graph.chartRef);
  test('历史标注串用未查证依据时拒绝读取',!validStudy({...graph,marks:[{kind:'level',refs:['f404']}]},graph.sessionId));
  const pairs=sample('比较两根收盘');pairs.series=graph.series;
  const pairTools=openStudyTools(pairs,{version:2,language:'zh',roles:{},mode:'agent'},{},new AbortController().signal,()=>{},()=>{});
  await pairTools.execute({tool:'bars',field:'close'},1);
  const [lastBar,firstBar]=[...pairTools.visible.keys()];
  await pairTools.execute({tool:'changes',refs:[firstBar,lastBar]},2);
  await pairTools.execute({tool:'changes',refs:[lastBar,firstBar]},2);
  test('同字段收盘变动由程序计算，反向时序不接受',pairs.facts.find(f=>f.group==='change')?.change===23&&pairTools.log.at(-1)?.state==='missing');
  const difference=pairs.facts.find(f=>f.group==='change')!;
  test('程序计算为正的差额，不支持相反的文字结论',check('收盘上升',difference.id,pairs.facts)&&!check('收盘下降',difference.id,pairs.facts));
  const eight=sample('检查归档兼容');eight.mode='quick';
  const claims=Array.from({length:8},(_,i)=>({kind:'interpretation' as const,text:'已核对样本 '+i,refs:[`f${i+1}`]}));
  eight.seats=[{role:'lead',model:'offline',sent:true,tokens:1,duration:1,state:'ready',opinion:{bias:'unclear',claims,refs:claims.flatMap(c=>c.refs),explanation:claims.map(c=>c.text).join('\n'),counter:null,watch:null}}];
  const report=studyReport(eight),reopened=readResearchReport({report},report.id);
  test('八条判断可归档重开，所有依据完整保留',reopened.draft.findings.length===8&&reopened.evidence.length===eight.facts.length);
  const repaired=await simulate(i=>i.round===1?{queries:[{tool:'trades',market:'not-a-venue'}]}:i.round===2?{queries:[{tool:'trades',market:market.id}]}:{claims:[claim('买方占优')]});
  test('模型先查错市场，可以按返回错误修正，不自动代换成别的市场',repaired.seen[1].facts.length===0&&repaired.s.lookups?.[0].round===2&&repaired.s.seats[0].state==='ready');
  const tentative=await simulate(i=>i.round===1?{queries:[{tool:'trades'}]}:{bias:'bullish',claims:[{...claim('买方可能占优'),kind:'hypothesis'}]});
  test('不把旧格式推测自动升级为方向标签，也不改写推测原句',!tentative.s.seats[0].opinion?.bias&&studyReport(tentative.s).draft.summary.includes('买方可能占优'));
  const a=sample('只看盘口'),stop=new AbortController();
  const request={version:2,language:'zh',roles:{},mode:'agent'} as const;
  const tools=openStudyTools(a,request,{},stop.signal,()=>{},()=>{});
  await tools.execute({tool:'trades'},1);
  const duplicate=await tools.execute({tool:'trades'},2),wrong=await tools.execute({tool:'trades',market:'another'},2);
  const follow=a.lookups;
  test('峰值时段来自原始分段；不重复查、拒绝快照外市场',duplicate==='already_read'&&wrong==='market_unavailable'&&follow?.length===1&&follow[0].refs.some(id=>a.facts.some(f=>f.id===id&&f.metric==='detail:trades'&&f.to===from+30000)));
  const past=sample('私人记录不作市场依据');past.sessionId=a.sessionId;past.observed=to+1;
  const future={...past,snapshotId:crypto.randomUUID(),observed:to+60000,facts:past.facts.map(f=>({...f,label:'未来'}))};
  const foreign=sample('别的会话');foreign.observed=to+1;foreign.facts.forEach(f=>{f.label='其他会话';});
  const memory=openStudyTools(a,request,{history:[foreign,past,future]},stop.signal,()=>{},()=>{});
  await memory.execute({tool:'history'},1);
  const prior=[...memory.visible.values()];
  test('历史记录限同会话此前数据，不混入未来或私人文本',prior.map(f=>f.metric).sort().join(',')==='history:bidWall,history:delta:USD,history:obi,history:oi,history:pace'&&prior.every(f=>f.to<=past.observed)&&!/私人|未来|其他会话/.test(JSON.stringify(prior)));
  s.parent=crypto.randomUUID();const old=JSON.stringify(s.facts);let fetched=false;
  const reuse=openStudyTools(s,request,{loadNews:async()=>{fetched=true;}},stop.signal,()=>{},()=>{});
  await reuse.execute({tool:'trades'},1);await reuse.execute({tool:'news'},1);
  test('原快照复查不联网、不追加或覆盖原始事实',!fetched&&JSON.stringify(s.facts)===old);
  const partial=sample('成交速度');partial.venues[0].bins[0].covered-=1000;
  await openStudyTools(partial,request,{},stop.signal,()=>{},()=>{}).execute({tool:'pace'},1);
  test('缺一秒不生成整窗成交峰值',!partial.facts.some(f=>f.metric==='detail:pace'));
  test('自然语言标线由模型决定，手选流派及撤销保留原执行路径',studyIntent('帮我画出趋势线',false,true)==='study'&&studyIntent('用缠论分析当前BTC',true,true)==='legacy'&&studyIntent('撤销上一次AI图形操作',false,true)==='legacy');
  test('异动不引用同期和事后新闻',!allowedFact({...s,event:true},facts[8])&&!allowedFact({...s,event:true},facts[9]));
  test('识别正确和相反的买卖额',check('主动买入高于主动卖出','f1')&&!check('卖出高于买入','f1'));
  test('错误市场与样本冒充完整窗口均不通过',!check('现货买方占优','f1')&&!check('OKX 买盘占优','f1')&&!check('买方占优','f1',[{...base,coverage:'partial'}]));
  test('前后窗速度减慢，但窗内末段可以加快',check('成交速度放缓','f2')&&check('首段到末段成交加快','f3')&&!check('成交加快','f2'));
  const walls=[{...facts[6],change:-10},{...facts[6],id:'f11',metric:'askWall',value:'100 @ 20 → 200 USD @ 21'}];
  const w=readOpinion(JSON.stringify({claims:[{kind:'interpretation',wall:'decreased',refs:['f7']},{kind:'interpretation',wall:'increased',refs:['f11']},{kind:'limit',wall:'different-price',refs:['f11']}]}),'lead',walls);
  test('同价买墙减少，而卖墙换价，不把金额变化误作同价比较',w?.claims?.length===2&&w.explanation.includes('金额减少')&&w.explanation.includes('价位已变'));
  test('拒绝相反持仓增减、不同价位挂单减少、强平引发上涨',!check('持仓量增加','f5')&&!check('买墙明显减少','f7')&&!check('强平引发上涨','f6'));
  test('技术周期与方向必须匹配',check('1h 高低点下移','f8')&&!check('4h 高低点下移','f8')&&!check('1h 高低点抬升','f8'));
  const mixed=[{...facts[7],metric:'close:1h',label:'1h · 收盘 / EMA20'},{...facts[7],id:'f12',metric:'break',label:'4h · 收盘下破'}];
  test('只引用四小时下破时，不能同时断言一小时也下破',!readOpinion(JSON.stringify({claims:[{...claim('1h 与 4h 收盘区间下破'),refs:['f8','f12']}]}),'lead',mixed)&&check('4h 收盘区间下破','f12',mixed));
  test('成交差额不能证明成交集中在末段或多家交易所同向',!check('成交量集中在窗口末段','f1')&&!check('多个场所同向卖盘','f1'));
  test('不把合计当多数、不把收盘价当量比',!check('多数交易所同向','f1')&&!check('1h 前区间量能偏弱','f8',mixed));
  const totals:Fact[]=[{...base,id:'f41',market:'aggregate:spot',metric:'aggregate:spot',members:['coinbase:BTC-USD'],tone:'down',amount:-400},
    {...base,id:'f42',market:'aggregate:perpetual',metric:'aggregate:perpetual',members:[market.id]}];
  const tape=sample('跨所成交');
  tape.facts=[...Array.from({length:39},(_,i)=>({...facts[1],id:`f${i+1}`})),{...base,id:'f40'},...totals];
  const paging=openStudyTools(tape,request,{},stop.signal,()=>{},()=>{});
  await paging.execute({tool:'trades'},1);
  test('跨所成交首屏可以核对两组合计和单所，不遗漏分页后的合计',totals.every(f=>paging.visible.has(f.id))&&paging.visible.has('f40'));
  const both=(text:string)=>readOpinion(JSON.stringify({claims:[{...claim(text),refs:['f41','f42']}]}),'lead',totals);
  test('现货与永续方向相反时逐句核验，不允许交换方向',both('现货合计净卖出，永续合计净买入')&&!both('现货合计净买入，永续合计净卖出'));
  test('主动买卖占优要与引用一致，两个市场不能证明时间上的反转',both('现货合计为主动卖占优，永续合计为主动买占优')&&!both('现货合计为主动买占优，永续合计为主动卖占优')&&!both('现货合计为主动卖占优，永续合计则转为主动买占优'));
  const reversal=(before:number)=>readOpinion(JSON.stringify({claims:[{...claim('永续转为净买入'),refs:['f1','f43']}]}),'lead',[base,{...base,group:'change',id:'f43',metric:'history:delta:USD',amount:before,tone:before<0?'down':'up',from:from-60000,to:from}]);
  test('同一市场前后两段净成交确实反向时可表述为转向',reversal(-100)&&!reversal(100));
  const large=[{...base,metric:'large:USD',coverage:'partial' as const}];
  test('部分大单样本不能证明其他查询失败',check('大单样本只覆盖部分窗口','f1',large)&&!check('大单样本只覆盖部分窗口，此前补查返回不可用','f1',large));
  test('单所不能冒充合计，合计不能冒充单所',!check('永续合计净买入','f1')&&!check('Coinbase 净卖出','f41',totals)&&!check('现货合计净买入','f41',totals));
  const raw=JSON.stringify({bias:'bullish',claims:[claim('买方占优'),claim('卖方占优'),claim('持仓量回落','f5'),claim('不存在的事实','f404'),claim('建议现在做多')],checks:[]});
  let removed=0;const verified=readOpinion(raw,'lead',facts,undefined,n=>removed=n);
  test('五条判断保留两条，缺反证不强行给出方向',removed===3&&verified?.explanation==='买方占优\n持仓量回落'&&verified.bias==='unclear');
  const alternate=readOpinion(JSON.stringify({claims:[{kind:'counter_evidence',text:'1h 高低点下移',refs:'f8'},{explanation:'持仓量回落',refs:['f5']},{kind:'局限',explanation:'报道仅为评论',refs:'f9'}]}),'challenge',facts);
  test('反方替代写法及单个引用仍按每条证据核对',alternate?.claims?.map(c=>c.kind).join(',')==='counter,counter,limit'&&alternate.counter==='f8');
  const variants=readOpinion(JSON.stringify({claims:[{kind:'fact',text:'卖方占优',refs:'f1'},{kind:'observation',text:'报道仅为评论',refs:'f10'},
    {kind:'analysis',text:'买方占优',refs:'f1,f2'},{kind:'action',text:'买方占优',refs:'f1'},{kind:'analysis',text:'建议现在做多',refs:'f1'},
    {kind:'fact',text:'持仓量回落',refs:'f404'},{kind:'fact',text:'卖方占优',explanation:'买方占优',refs:'f1'}]}),'lead',facts);
  test('别名不放过反向、事后、无效引用、指令或矛盾正文',!variants);
  const news=readOpinion(JSON.stringify({claims:[{kind:'observation',text:'报道提及市场预期',refs:'f9'},{kind:'limitation',text:'新闻来源尚待核对',refs:'f10'}],watch:'f10',counter:'f10'}),'news',facts);
  test('消息仅保留当时的报道，事后信息不能作反证',news?.claims?.length===1&&news.refs[0]==='f9'&&news.counter===null&&news.watch===null);
  const saved={...a,mode:'quick',seats:[{role:'lead',state:'ready',sent:true,opinion:verified,omitted:removed,model:'test',duration:1,tokens:1}]};
  test('可保存逐条引用，旧版记录仍可读，错误引用拒绝',validStudy(saved,a.sessionId)&&validStudy({...a,mode:'local',lookups:undefined},a.sessionId)&&!validStudy({...saved,lookups:[{...a.lookups![0],refs:['f999']}]},a.sessionId));
  const legacy=JSON.stringify({bias:'unclear',explanation:'持仓量回落',refs:['f5'],counter:null,watch:null});
  test('旧版单段回答兼容，仍拒绝错误方向',readOpinion(legacy,'lead',facts)&&!readOpinion(legacy.replace('回落','增加'),'lead',facts));
  const body=JSON.stringify({claims:[claim('买方有优势'),claim('持仓量回落','f5')]}).replace('买','\\u4e70');
  const deltas=Array.from(body).map(content=>({choices:[{index:0,delta:{content}}]}));
  const wire=[...deltas,{choices:[{finish_reason:'stop',delta:{}}]}].map(o=>'data: '+JSON.stringify(o)+'\n\n').join('')+'data: [DONE]\n\n';
  let output='';await readStudyStream(new Response(wire),'chat-completions','lead',d=>{if(d.channel==='answer')output+=d.text;});
  test('逐字符分片还原两段正文，不显示 JSON 和引用参数',output==='买方有优势\n持仓量回落');
  const fragmented=JSON.stringify({blocks:[{type:'text',text:'**比较**\n“买方”'},{type:'metrics',refs:['f1','f2']},{type:'text',text:'另一个角度："量"'}],marks:[{text:'不应泄漏'}]}).replace('买','\\u4e70');
  const chunks=[...fragmented].map(content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n').join('');
  let preview='';await readStudyStream(new Response(chunks+'data: {"choices":[{"finish_reason":"stop","delta":{}}]}\n\ndata: [DONE]\n\n'),'chat-completions','lead',d=>{if(d.channel==='answer')preview+=d.text;});
  test('组件流逐字符解析 Markdown、转义和换行，不泄漏标注或引用',preview==='**比较**\n“买方”\n另一个角度："量"');
  const demo=sample('主动买盘增加，价格为什么没有跟上？');
  demo.facts=[{...base,label:'主动成交差额',value:'+600.0 USD'},
    {...facts[1],label:'每秒成交额',value:'200 → 100 USD/s',tone:'down'},
    {...facts[3],id:'f3',label:'盘口失衡',value:'+0.10'},
    {...facts[4],id:'f4',label:'持仓量',value:'100 → 90 BTC'},
    {...facts[7],id:'f5',label:'1h · 价格结构',value:'高低点下移',from:from-3600000,to:from},
    {...facts[8],id:'f6',relation:'before',label:'样本报道 · 市场周报',value:'成交活跃度回落',from:from-120000,to:from-119999},
    {...base,id:'f7',group:'structure',metric:'close:1m',label:'1m · 收盘',price:100,value:'100.0 USDT',tone:'flat'}];
  await simulate(i=>i.round===1?{queries:[{tool:'trades'},{tool:'price'},{tool:'depth'},{tool:'contracts'},{tool:'news'}]}:{blocks:[
    {type:'text',text:'**买单占优，但成交节奏在放慢。** 这一分钟的主动成交差额为正，不代表买盘在持续加速。'},
    {type:'metrics',refs:['f1','f2']},{type:'text',text:'### 价格跟上了吗？\n小时结构仍在下移。盘口只有局部样本，还不足以确认反转。',refs:['f5','f3']},
    {type:'table',refs:['f3','f4','f7']},{type:'timeline',text:'### 对照时间',refs:['f5','f1']},
    {type:'news',refs:['f6']},{type:'chart',refs:['f7']},
  ],marks:[{kind:'level',refs:['f7']}]},demo);
  test('指标、正文、对照、时间线、站内报道与图表锚点共用同一快照',demo.seats[0].opinion?.blocks?.length===7&&demo.marks?.length===1&&validStudy(demo,demo.sessionId));
  renderStudyPreview(demo);
  test('进行中时间只用完成的整秒，历史分钟不偏移',questionWindow('18:00',from+27431,'Asia/Shanghai')?.to===from+27000&&questionWindow('18:00',to+5000,'Asia/Shanghai')?.to===to);
  test('保留画线、撤销、概念教学及市场问答路由',['用缠论分析当前BTC','保留原图，补充一个FVG','撤销上一次AI图形操作','什么是吸收？'].every(q=>studyIntent(q)==='legacy')&&studyIntent('现在 BTC 的趋势怎么样？')==='study');
  const n=[...cases.values()].filter(Boolean).length;
  document.querySelector('h2')!.textContent=`${n} / ${cases.size} 通过`;
  const list=document.querySelector('.results')!;
  list.replaceChildren(...Array.from(cases,([title,ok])=>{const item=document.createElement('li');item.textContent=(ok?'通过　':'失败　')+title;item.style.color=ok?'#90d6b7':'#ff9191';return item;}));
}
document.querySelector('button')!.addEventListener('click',()=>{void run().catch(e=>{document.querySelector('h2')!.textContent='检查未完成：'+e.message;});});
