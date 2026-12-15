import type {AnalystRole} from '../shared/desk-review.ts';
import {blockRefs,blockText,canDisplayFact,opinionSchema,steps,studyBlockTypes,studyHighlights,studyTextLimit,type Fact,type StudyBlock,type StudySeat,type StudyOpinion} from '../shared/market-study.ts';

// A chart label is not a numeric assertion. Only exempt complete labels from
// the cited, measured structure, never arbitrary figures found in a headline.
function checkableProse(text:string,cited:Fact[]){
  const labels=new Set<string>();
  for(const f of cited){
    if(f.group!=='structure'||f.coverage==='missing')continue;
    const tf=f.metric?.match(/^(?:close|range|prior):(.+)$/)?.[1]??f.label.match(/^(\d+[mhdwM])(?: · |$)/)?.[1];
    if(!tf||!Object.hasOwn(steps,tf))continue;
    labels.add(tf);labels.add(tf.slice(0,-1)+({m:'分钟',h:'小时',d:'天',w:'周',M:'月'}[tf.slice(-1)]??''));
    if(f.metric==='close:'+tf){
      if(f.tone!=='unknown')labels.add('EMA20');
      if(/VWAP20 [\d,.]+/.test(f.value))labels.add('VWAP20');
    }
  }
  const prose=cited.some(f=>f.metric==='obi')?text.replace(/OBI\s*(?:·\s*)?±1%/gi,'OBI'):text;
  return prose.replace(/[\r\n]+/g,'').replace(/(?<![\w.])(?:EMA20|VWAP20|\d+\s*(?:[mMhdw]|分钟|小时|天|周|月))(?!\w)/g,label=>labels.has(label.replace(/\s/g,''))?' ':label);
}
// The browser records change only for two observations at the exact same price.
// A pair of differently priced maxima says nothing about either order filling.
export function wallRelation(f:Fact){
  if(!['bidWall','askWall'].includes(f.metric??'')||f.coverage==='missing')return;
  if(f.change!=null)return f.change>0?'increased':f.change<0?'decreased':'unchanged';
  return f.value.includes(' → ')?'different-price':'single';
}
function wallSummary(f:Fact,zh:boolean){
  const relation=wallRelation(f);if(!relation)return;
  const side=f.metric==='bidWall'?(zh?'最大买墙':'The largest bid wall'):(zh?'最大卖墙':'The largest ask wall');
  const detail={
    increased:['在同一价位的挂单金额增加。',' grew at the same price.'],
    decreased:['在同一价位的挂单金额减少。',' shrank at the same price.'],
    unchanged:['在同一价位的挂单金额未变。',' was unchanged at the same price.'],
    'different-price':['所在价位已变，无法比较同价挂单的增减。',' changed price; the amounts are not comparable at one price.'],
    single:['只有一次记录，无法判断增减。',' has only one observation.']};
  return side+detail[relation][zh?0:1];
}
// Only the relevant clause can establish that a particular timeframe broke a
// level. A close/EMA fact for 1h does not establish a 1h break cited next to 4h.
function timeframeClaims(text:string,cited:Fact[]){
  for(const part of text.split(/[，。；;!?！？\n]|,\s+(?!\d)/)){
    const intervals=Array.from(part.matchAll(/(?<![\w.])(\d+)\s*([mhdwM]|分钟|小时|天|周|月)(?!\w)/g),m=>m[1]+({分钟:'m',小时:'h',天:'d',周:'w',月:'M'}[m[2]]??m[2]));
    const up=/上破|向上突破|broke above/i.test(part),down=/下破|向下突破|跌破|broke below/i.test(part);
    for(const interval of intervals){
      if((up||down)&&!cited.some(f=>f.metric==='break'&&f.tone===(up?'up':'down')&&f.label.startsWith(interval+' · ')))return false;
      if(/高低点.{0,5}(?:抬升|上移|下移|下沉)/.test(part)&&!cited.some(f=>f.metric==='range:'+interval&&f.tone===(/抬升|上移/.test(part)?'up':'down')))return false;
      if(/EMA20|VWAP20/i.test(part)&&!cited.some(f=>f.metric==='close:'+interval))return false;
    }
    if(/(?:多数|大部分|大多数|全部)(?:交易所|市场|场所)|(?:majority of|most|all) (?:venues|exchanges)/i.test(part))return false;
    if(/多(?:个|家)(?:交易所|市场|场所).{0,10}(?:同向|一致|共同)|across multiple (?:venues|exchanges)/i.test(part)){
      const venues=cited.filter(f=>f.metric?.startsWith('delta:')&&f.coverage==='full');
      if(new Set(venues.map(f=>f.market)).size<2||new Set(venues.map(f=>f.tone)).size!==1)return false;
    }
    if(/量能偏|量比|放量|缩量|volume ratio/i.test(part)&&!cited.some(f=>f.metric==='event'||f.metric?.startsWith('prior:')))return false;
  }
  return true;
}
// A venue and its segment total need not have the same sign. Verify each
// explicitly scoped direction against its own row, not a vote over all refs.
function checkFlowClauses(text:string,flow:Fact[],cited:Fact[]){
  const pieces=text.split(/(?:[，。；;!?！？\n]|,\s+|而(?=现货|永续|合约))/);
  const checked:string[]=[];
  for(const part of pieces){
    const spot=/现货|\bspot\b/i.test(part),perp=/永续|合约|\bperps?\b/i.test(part);
    const aggregate=/合计|汇总|\b(?:aggregate|total)\b/i.test(part);
    const venues:string[]=part.toLowerCase().match(/\b(?:binance|okx|bybit|bitget|kucoin|coinbase|gateio|kraken|htx|hyperliquid|deribit|mexc)\b/g)??[];
    const applicable=flow.filter(f=>{
      const cash=f.members?f.market==='aggregate:spot':/spot:|^coinbase:/.test(f.market);
      if(spot!==perp&&spot!==cash)return false;
      if(venues.length)return !f.members&&venues.includes(f.market.split(':')[0].replace(/spot$/,''));
      return !aggregate||!!f.members;
    });
    const up=/净买入|主(?:动)?买占优|买(?:方|盘|入|单|压).{0,6}(?:占优|更强|主导|占上风|为主)|(?:差额|成交|Delta|Δ).{0,6}为正|net buy/i.test(part);
    const down=/净卖出|主(?:动)?卖占优|卖(?:方|盘|出|单|压).{0,6}(?:占优|更强|主导|占上风|为主)|(?:差额|成交|Delta|Δ).{0,6}为负|net sell/i.test(part);
    if(!up&&!down||/盘口|挂单|OBI|order book/i.test(part)){checked.push(part);continue;}
    if(up===down||!applicable.length||aggregate&&venues.length||applicable.some(f=>f.coverage!=='full'||f.tone!==(up?'up':'down')))return;
    // Two market totals at the same time are not a before/after comparison.
    if(/转为|转向|变为|翻转|逆转|\b(?:turned|flipped|switched)\b/i.test(part)){
      if(!applicable.every(f=>cited.some(prev=>{
        if(f.amount==null||prev.coverage!=='full')return false;
        if(prev.metric===`change:${f.metric}`&&prev.change!=null&&prev.to===f.to&&prev.from<=f.from&&
          (f.members||prev.market===f.market))return (f.amount-prev.change)*f.amount<0;
        return prev.metric===`history:${f.metric}`&&prev.market===f.market&&prev.to<=f.from&&
          prev.to-prev.from===f.to-f.from&&prev.amount!=null&&prev.amount*f.amount<0;
      })))return;
    }
    if(spot&&perp&&(!applicable.some(f=>/spot:|^coinbase:|^aggregate:spot$/.test(f.market))||!applicable.some(f=>!/spot:|^coinbase:|^aggregate:spot$/.test(f.market))))return;
    checked.push('');
  }
  return checked.join('，');
}
// The live protocol binds visuals to returned facts. It never scores, rewrites
// or drops prose based on its conclusion. Old provider shapes are adapted here
// too: even a gateway returning `claims` cannot re-enable the old opinion gate.
export function readStudyAnswer(reply:Record<string,unknown>,visible:ReadonlyMap<string,Fact>):StudyOpinion|undefined{
  const parts=Array.isArray(reply.blocks)?reply.blocks:Array.isArray(reply.claims)?reply.claims:[reply];
  const blocks:StudyBlock[]=[];
  for(const item of parts){
    const part=typeof item==='string'?{text:item}:item;
    if(!part||typeof part!=='object'||Array.isArray(part))continue;
    const value=part.text??part.explanation??part.answer;
    const text=typeof value==='string'?value:'';
    const type=studyBlockTypes.find(name=>name===part.type)??'text';
    const keys=Array.isArray(part.refs)?part.refs:part.refs==null?[]:[part.refs];
    const refs:string[]=[],flow:Fact[]=[];
    let unresolved=0;
    for(const key of new Set(keys)){
      const f=typeof key==='string'?visible.get(key):undefined;
      if(!f||!canDisplayFact(type,f)){unresolved++;continue;}
      refs.push(f.id);
      if(f.members||f.metric?.startsWith('delta:'))flow.push(f);
    }
    if(!text.trim()&&!refs.length)continue;
    const block:StudyBlock={type:refs.length?type:'text',text,refs};
    const highlights=studyHighlights(text,part.highlights);
    if(highlights.length)block.highlights=highlights;
    if(unresolved)block.unresolved=unresolved;
    // An apparent mismatch is a cue to look at the rows, never a veto on an interpretation.
    if(flow.length&&checkFlowClauses(text,flow,refs.map(id=>visible.get(id)!))==null)block.compareFlow=true;
    blocks.push(block);
  }
  if(!blocks.length)return;
  const answer=opinionSchema.safeParse({blocks,refs:blockRefs(blocks),explanation:blockText(blocks),counter:null,watch:null});
  return answer.success?answer.data:undefined;
}

// Compatibility verifier for the previous, typed-claim protocol. It is not a
// step in a live investigation; keep it separate from presentation validation.
function verifyOpinion(raw:unknown,role:AnalystRole,facts:Fact[],reason?:(issue:NonNullable<StudySeat['issue']>)=>void){
  reason?.('format');
  if(typeof raw!=='string'||raw.length>studyTextLimit)return;
  try{
    const o=opinionSchema.parse(JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,'')));
    if(o.claims)return;
    const byId=new Map(facts.filter(f=>f.coverage!=='missing'&&f.relation!=='after').map(f=>[f.id,f]));
    reason?.('references');
    if(new Set(o.refs).size!==o.refs.length||[...o.refs,o.watch,o.counter].some(id=>id!==null&&!byId.has(id)))return;
    const cited=o.refs.map(id=>byId.get(id)!);
    const direction=o.bias==='bullish'?'up':o.bias==='bearish'?'down':null;
    reason?.('bias');
    if(role==='news'&&o.bias!=='unclear')return;
    if(direction&&!cited.some(f=>f.tone===direction))return;
    if(role==='lead'&&direction&&!cited.some(f=>f.coverage==='full'&&f.tone===direction&&(f.group==='structure'||f.group==='flow')))return;
    if(o.bias==='mixed'&&(!cited.some(f=>f.tone==='up')||!cited.some(f=>f.tone==='down')))return;
    reason?.('counter');
    if(role==='lead'&&direction&&facts.some(f=>f.tone===(direction==='up'?'down':'up'))&&(!o.counter||byId.get(o.counter)?.tone!==(direction==='up'?'down':'up')))return;
    reason?.('watch');
    if(o.watch&&!byId.get(o.watch)?.price)return;
    reason?.('wording');
    const flow=cited.filter(f=>f.metric?.startsWith('delta:')||f.members);
    const dominance=(side:'up'|'down')=>flow.length>0&&flow.every(f=>f.coverage==='full'&&f.tone===side);
    const comparison=checkableProse(o.explanation,cited).replace(/(?:主动)?(买入|卖出)(?:额|金额)?(高于|低于|超过|大于|小于|多于|少于)(?:主动)?(买入|卖出)(?:额|金额)?/g,(text,left,op,right)=>{
      const up=(left==='买入')===/高于|超过|大于|多于/.test(op);
      return left!==right&&dominance(up?'up':'down')?' ':text;
    });
    if(/[\p{N}<>%$#`*\[\]]|https?:|高于|低于|大于|小于|超过|多于|少于|先于|早于|晚于|主力开|鲸鱼开|必然|确定是|建议.{0,6}(?:买入|卖出|做多|做空)|入场|止盈|止损|开仓|下单|\b(?:higher|lower|greater|less|more) than\b|\b(?:buy now|sell now|go long|go short|stop loss|take profit|guaranteed)\b/iu.test(comparison))return;
    reason?.('support');
    if(!timeframeClaims(o.explanation,cited))return;
    const pairs=cited.filter(f=>f.metric?.startsWith('pair:'));
    if(pairs.length){
      const rising=/上升|上移|变高|上扬|抬高|变大|上涨|增加|增长|扩大|\b(?:rose|increased|gained|higher)\b/i.test(o.explanation);
      const falling=/下降|下移|变低|走低|减少|回落|下跌|缩小|\b(?:fell|decreased|declined|lower)\b/i.test(o.explanation);
      const flat=/持平|不变|未变|\b(?:flat|unchanged)\b/i.test(o.explanation);
      if(pairs.some(f=>f.change==null||rising&&f.change<=0||falling&&f.change>=0||flat&&f.change!==0))return;
    }
    const markets=cited.map(f=>f.market.split(':')[0].replace(/spot$/,''));
    for(const name of o.explanation.toLowerCase().match(/\b(?:binance|okx|bybit|bitget|kucoin|coinbase|gateio|kraken|htx|hyperliquid|deribit|mexc)\b/g)??[])if(!markets.includes(name))return;
    const hasMarket=(kind:'spot'|'perpetual')=>flow.some(f=>f.members?f.metric==='aggregate:'+kind:(/spot:|^coinbase:/.test(f.market))===(kind==='spot'));
    if(flow.length&&/(?:现货|\bspot\b)/i.test(o.explanation)&&!hasMarket('spot'))return;
    if(flow.length&&/(?:合约|永续|\bperps?\b)/i.test(o.explanation)&&!hasMarket('perpetual'))return;
    // Query errors are recorded by the tool, never established by a trade sample.
    if(/(?:查证|查询|补查|调取|请求).{0,12}(?:不可用|失败|报错|超时)|\b(?:query|lookup|request) (?:failed|timed out|was unavailable)\b/i.test(o.explanation))return;
    const remainingFlow=checkFlowClauses(o.explanation,flow,cited);
    if(remainingFlow==null)return;
    if(/(?:高低点|价格结构|区间).{0,6}(?:抬升|上移)|higher highs/i.test(o.explanation)&&!cited.some(f=>f.metric?.startsWith('range:')&&f.tone==='up'))return;
    if(/(?:高低点|价格结构|区间).{0,6}(?:下移|下沉)|lower lows/i.test(o.explanation)&&!cited.some(f=>f.metric?.startsWith('range:')&&f.tone==='down'))return;
    if(/偏多|看多|bullish/i.test(o.explanation)&&!cited.some(f=>f.tone==='up'&&f.coverage==='full'))return;
    if(/偏空|看空|bearish/i.test(o.explanation)&&!cited.some(f=>f.tone==='down'&&f.coverage==='full'))return;
    const supports=(metric:string,sign:number)=>{
      const rows=cited.filter(f=>f.metric===metric);
      return rows.length>0&&rows.every(f=>f.change!=null&&sign*f.change>0);
    };
    // Net signed volume, even per second, does not establish concentration of gross turnover.
    if(/成交(?:额|量)?.{0,8}集中|(?:首段|末段).{0,8}(?:放量|集中成交)|volume.{0,12}concentrat|most (?:of the )?volume/i.test(o.explanation))return;
    if(/成交(?:额|量)?.{0,5}(?:最快|峰值)|peak turnover/i.test(o.explanation)&&!cited.some(f=>f.metric==='detail:pace'||f.metric==='detail:trades'))return;
    if(/(?:主动买卖|主动成交|成交差额|净成交).{0,12}(?:偏向卖方|卖方为主|净卖出|为负)/i.test(remainingFlow)&&!dominance('down'))return;
    if(/(?:主动买卖|主动成交|成交差额|净成交).{0,12}(?:偏向买方|买方为主|净买入|为正)/i.test(remainingFlow)&&!dominance('up'))return;
    for(const [key,pattern] of [['bidWall',/买墙|bid wall/i],['askWall',/卖墙|ask wall/i]] as const){
      if(!pattern.test(o.explanation))continue;
      if(!cited.some(f=>f.metric===key))return;
      const wall=cited.find(f=>f.metric===key)!;
      if(/价位(?:已)?(?:发生)?(?:变化|改变|变动|不同|上移|下移)|换价|不同价位|changed price/i.test(o.explanation)&&wallRelation(wall)!=='different-price')return;
      const assertion=o.explanation.replace(/(?:无法|不能|难以|不足以)(?:直接)?(?:据此)?(?:判断|确认|断定|比较|说明|认定|证明)[^，。；]{0,16}(?:减少|增加|变薄|变厚|增减)/g,'');
      if(/变薄|削弱|减弱|减少|缩小|下降|shr[ai]nk|thinn|weaken/i.test(assertion)&&!supports(key,-1))return;
      if(/增强|变厚|增加|增多|堆积|上升|grew|growing|strengthen/i.test(assertion)&&!supports(key,1))return;
    }
    if(/(?:挂单|买墙|卖墙).{0,8}(?:被吃|被消耗|撤掉|主动撤|成交了)|wall.{0,8}(?:eaten|pulled|absorbed)/i.test(o.explanation))return;
    if(/(?:强平|爆仓|清算).{0,9}(?:滞后|在后|随后|发生在.{0,6}之后)|先.{0,4}(?:涨|跌|偏移|变动).{0,6}(?:强平|爆仓)|liquidations?.{0,12}(?:followed|lagged)/i.test(o.explanation)&&!supports('liq-timing',1))return;
    if(/(?:吸收|absorption)/i.test(o.explanation)&&!cited.some(f=>f.group==='book'&&/吸收|absorption/i.test(f.label)))return;
    if(/(?:冰山|iceberg)/i.test(o.explanation)&&!cited.some(f=>f.group==='book'&&/冰山|iceberg/i.test(f.label)))return;
    if(/(?:持仓量|未平仓|\bOI\b|open interest).{0,8}(?:增加|升高|上升|走高|攀升|增长|rising|rose|grew|increas)/i.test(o.explanation)&&!supports('oi',1))return;
    if(/(?:持仓量|未平仓|\bOI\b|open interest).{0,8}(?:下降|走低|回落|减少|下滑|萎缩|falling|fell|declin|decreas)/i.test(o.explanation)&&!supports('oi',-1))return;
    const rateKey=/首段|末段|first segment|last segment/i.test(o.explanation)?'speed':'pace';
    if(/(?:成交速[度率]|成交|turnover|trading).{0,8}(?:加快|加速|accelerat|变快|提速)|成交速[度率].{0,6}(?:上升|增加|提高|走高)/i.test(o.explanation)&&!supports(rateKey,1))return;
    if(/(?:成交速[度率]|成交|turnover|trading).{0,8}(?:放缓|减速|变慢|slow)|成交速[度率].{0,6}(?:下降|降低|减少|走低|回落)/i.test(o.explanation)&&!supports(rateKey,-1))return;
    if(/上破|向上突破|broke above/i.test(o.explanation)&&!cited.some(f=>f.metric==='break'&&f.tone==='up'))return;
    if(/下破|向下突破|跌破|broke below/i.test(o.explanation)&&!cited.some(f=>f.metric==='break'&&f.tone==='down'))return;
    if(/归因于|引发了|证实了|确定.{0,5}导致|大户.{0,5}(建仓|平仓|增仓|减仓)|caused by|triggered by|opened (?:a |the )?(long|short)|closed (?:a |the )?(long|short)|whale (?:bought|sold)|净流入|净流出|capital (?:in|out)flow/i.test(o.explanation))return;
    if(/持仓量|未平仓|\bOI\b|open interest/i.test(o.explanation)&&!cited.some(f=>f.metric==='oi'))return;
    if(/空(?:头|单)(?:爆仓|强平|被清算)|short liquidations?/i.test(o.explanation)&&!cited.some(f=>f.metric==='liq:short'))return;
    if(/多(?:头|单)(?:爆仓|强平|被清算)|long liquidations?/i.test(o.explanation)&&!cited.some(f=>f.metric==='liq:long'))return;
    if(/(?:新闻|消息|公告)(?:推动|驱动|刺激|催化)|news catalyst/i.test(o.explanation)&&!cited.some(f=>f.story&&f.relation==='before'))return;
    if(/(?:现货|永续|合约).{0,4}(?:领涨|领跌|先动|率先)|(?:spot|perps?) (?:leads?|led)/i.test(o.explanation))return;
    const sideSupported=(side:'up'|'down')=>dominance(side)||(!flow.length&&/盘口|挂单|OBI|order book/i.test(o.explanation)&&cited.some(f=>f.metric==='obi'&&f.tone===side));
    if(/买(?:盘|方|入|单|压)[^卖，。]{0,7}(?:占优|更强|主导|占据优势|占上风|为主|压倒)|buy(?:ing|ers?).{0,12}(?:domin|stronger|outweigh)/i.test(remainingFlow)&&!sideSupported('up'))return;
    if(/卖(?:盘|方|出|单|压)[^买，。]{0,7}(?:占优|更强|主导|占据优势|占上风|为主|压倒)|sell(?:ing|ers?).{0,12}(?:domin|stronger|outweigh)/i.test(remainingFlow)&&!sideSupported('down'))return;
    if(/(?:强平|爆仓|清算).{0,9}(?:导致|引发|引起|带动|先行|率先|触发|起因|启动|推升)|liquidations?.{0,12}(?:led|caused|triggered)/i.test(o.explanation))return;
    if(/(?:强平|爆仓|清算|liquidation)/i.test(o.explanation)&&!cited.some(f=>f.metric?.startsWith('liq:')||f.metric==='liq-timing'))return;
    if(/(?:盘口|买墙|卖墙|挂单|\bobi\b|order book|depth imbalance)/i.test(o.explanation)&&!cited.some(f=>f.group==='book'))return;
    if(/(?:大额成交|大单|大额主动|large prints|large trades)/i.test(o.explanation)&&!cited.some(f=>f.metric?.startsWith('large:')))return;
    if(/(?:资金费率|funding rate)/i.test(o.explanation)&&!cited.some(f=>f.metric==='funding'||f.label==='已结资金费率'||f.label==='Settled funding'))return;
    if(/(?:消息|公告|新闻|报道|news|headline)/i.test(o.explanation)&&!cited.some(f=>f.story))return;
    if(/(?:^|[，。；,;\s])(?:建议|应该|可直接|立即|请)?(?:买入|卖出|做多|做空)(?:$|[，。；,;\s])|\b(?:buy|sell) (?:btc|eth|this|the dip)\b|由.{0,20}导致|必涨|必跌/i.test(o.explanation))return;
    return o;
  }catch{return;}
}
type Issue=NonNullable<StudySeat['issue']>;
type Claim=NonNullable<StudyOpinion['claims']>[number];
// Normalise the envelope only. Never infer an evidence id from the question,
// the order of the facts, or an earlier researcher's response.
function claimKind(value:unknown,role:AnalystRole):Claim['kind']|undefined{
  if(value==null)return role==='challenge'?'counter':'interpretation';
  if(typeof value!=='string')return;
  switch(value.trim().toLowerCase().replace(/[ _-]/g,'')){
    case 'interpretation':case 'fact':case 'observation':case 'analysis':case '解读':case '观察':case '事实':return 'interpretation';
    case 'counter':case 'counterevidence':case 'counterargument':case 'challenge':case '反证':case '反例':return 'counter';
    case 'limit':case 'limitation':case '局限':case '限制':return 'limit';
    case 'hypothesis':case 'inference':case '推测':case '可能解释':return 'hypothesis';
  }
}
// Validate each assertion against only the evidence the author saw. An invalid
// assertion is never copied into a follow-up or the saved report.
export function readOpinion(raw:unknown,role:AnalystRole,facts:Fact[],reason?:(issue:Issue)=>void,omitted?:(n:number)=>void,zh=true):StudyOpinion|undefined{
  reason?.('format');
  if(typeof raw!=='string'||raw.length>studyTextLimit)return;
  let data;
  try{data=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{return;}
  if(!data||typeof data!=='object'||Array.isArray(data))return;
  delete data.checks;
  if(data.blocks)return readStudyAnswer(data,new Map(facts.map(f=>[f.id,f])));
  if(!('claims' in data))return verifyOpinion(JSON.stringify(data),role,facts,reason);
  if(!Array.isArray(data.claims)||!data.claims.length)return;
  const claims:NonNullable<StudyOpinion['claims']>=[],ids=new Set<string>();
  for(const c of data.claims){
    if(!c||typeof c!=='object'||Array.isArray(c))continue;
    const kind=claimKind(c.kind,role);
    if(!kind)continue;
    const refs=typeof c.refs==='string'?[c.refs]:c.refs;
    if(!Array.isArray(refs)||refs.length<1||!refs.every(id=>typeof id==='string'&&/^f\d+$/.test(id))){reason?.('references');continue;}
    if(c.wall!=null){
      const wall=refs.length===1?facts.find(f=>f.id===refs[0]):undefined;
      if(!wall||wallRelation(wall)!==c.wall||wall.relation==='after'){reason?.('support');continue;}
      const text=wallSummary(wall,zh);
      if(!text||claims.some(x=>x.text===text))continue;
      ids.add(wall.id);claims.push({kind:c.wall==='single'?'limit':kind,refs:[wall.id],text});continue;
    }
    const explanation=c.explanation??c.text;
    if(typeof explanation!=='string'||(c.text!=null&&c.text!==explanation))continue;
    const checked=verifyOpinion(JSON.stringify({bias:'unclear',explanation,refs,counter:null,watch:null}),role,facts,reason);
    if(!checked||claims.some(x=>x.text===checked.explanation))continue;
    const tentative=kind==='interpretation'&&/(?:可能|推测|猜测|似乎|或许|疑似|假设|推断|\bmay\b|\bmight\b|\bcould\b|hypothe|suggests?\b)/i.test(checked.explanation);
    claims.push({text:checked.explanation,refs:checked.refs,kind:tentative?'hypothesis':kind});
    checked.refs.forEach(id=>ids.add(id));
  }
  const dropped=data.claims.length-claims.length;
  if(dropped)omitted?.(dropped);
  if(!claims.length)return;
  const primary=new Set(claims.filter(c=>c.kind==='interpretation').flatMap(c=>c.refs));
  const support=facts.filter(f=>primary.has(f.id)&&f.coverage==='full'&&(f.group==='structure'||f.group==='flow'));
  const has=(tone:string)=>support.some(f=>f.tone===tone);
  const usable=facts.filter(f=>f.coverage!=='missing'&&f.relation!=='after');
  // The author's first verified counterpoint comes first, not the oldest row
  // in the source feed. A rejected claim must not be promoted via its id.
  const firstCounter=claims.find(c=>c.kind==='counter')?.refs[0];
  const counter=usable.find(f=>f.id===data.counter&&ids.has(f.id))??usable.find(f=>f.id===firstCounter);
  const watch=usable.find(f=>f.id===data.watch&&f.price!=null);
  let bias:StudyOpinion['bias']='unclear';
  if(role!=='news'&&role!=='challenge'){
    if(data.bias==='mixed'&&has('up')&&has('down'))bias='mixed';
    const sign=data.bias==='bullish'?'up':data.bias==='bearish'?'down':null;
    const opposite=sign==='up'?'down':'up';
    if(sign&&has(sign)&&(!facts.some(f=>f.tone===opposite)||counter?.tone===opposite))bias=data.bias;
  }
  return {bias,claims,explanation:claims.map(c=>c.text).join('\n'),refs:[...ids],counter:counter?.id??null,watch:watch?.id??null};
}
