import {declinesRequestDrawings,teachingRequest} from './analysis-request.ts';
import {isChartEditRequest,isChartExplanationRequest} from './chart-edit.ts';
import {isChartCorrectionRequest} from './chart-correction.ts';
import {isChartHistoryRequest} from './chart-history.ts';
import {strategyRequest} from './trade-request.ts';
import {requestedAnalysisMethod} from './analysis-method.ts';
import {resolveChartRequest} from './chart-request.ts';

export function studyMatchesMarket(text:string,symbol:string,interval:string){
  const {target,symbols}=resolveChartRequest(text,{symbol,interval});
  if(symbols.length>1)return false;
  const pair=symbol.replace('/','');
  if(target.symbol.replace('/','')===pair)return true;
  // A bare asset is an alias on the current chart. Never rewrite an explicit quote.
  return pair.endsWith('USD')&&target.symbol.replace('/','')===pair+'T'&&!/USDT|USDC/i.test(text);
}

export function mixedTeaching(input:string){
  return teachingRequest(input)&&!/(?:只讲|只解释|只要概念|不要行情|无需行情|concept only|educational only)/i.test(input)&&
    /现在|目前|当前|此刻|今天|最新|刚才|行情|高吗|低吗|偏高|偏低|\b(?:now|current(?:ly)?|today|latest|right now)\b/i.test(input);
}
export function studyIntent(input:string,selectedSchool=false,autonomous=false){
  const text=input.normalize('NFKC').trim();
  if(autonomous&&mixedTeaching(text)&&!/(?:我的持仓|我的账户|我的仓位|my (?:position|account)|撤销|删除|补画|修改)/i.test(text))return 'study';
  if(/^what(?:'s| is| are)\b/i.test(text)&&/\b(?:trend|price|bias|direction|volume|liquidations?|funding|open interest)\b/i.test(text)&&/\b(?:current|currently|right now|today|latest|BTC|ETH|market|spot|perp)\b/i.test(text))return 'study';
  if(/^what(?:'s| is| are) (?:the )?(?:current |latest )?(?:market )?(?:trend|price|bias|open interest|funding rate|volume|direction)(?:\s+(?:on|for|right|now|of|today)\b.*)?[?？]?$/i.test(text))return 'study';
  if(teachingRequest(text)||isChartCorrectionRequest(text)||isChartHistoryRequest(text)||/撤销|重做|删除|改线|移除|隐藏|补画|修改|\b(?:undo|redo|remove|hide|rename)\b/i.test(text))return 'legacy';
  if(/仓位(?:测算|计算)|(?:计算|测算|算下|算一下).{0,15}(?:仓位|仓量)|\bposition siz/i.test(text)||strategyRequest(text))return 'plan';
  if(/我的(?:持仓|仓位|资产)|台账|\bmy (?:position|holdings|portfolio)\b/i.test(text))return 'positions';
  if(/提醒|预警|\balert\b/i.test(text))return 'legacy';
  // Keep explicit edits and user-selected permanent drawing workflows separate.
  // An ordinary research request (including a request to mark a chart) has no preset method.
  if(autonomous&&!selectedSchool){
    if(isChartExplanationRequest(text)||/这条.{0,8}线|this (?:trend)?line/i.test(text))return 'linked';
    if(isChartEditRequest(text))return 'legacy';
    return 'study';
  }
  const paired=/爆仓|强平|资金费率|交易所|主动成交|订单流支持|结合.{0,15}订单流|\b(?:oi|liquidations?|with order flow)\b/i.test(text);
  if(isChartExplanationRequest(text)||/这条.{0,8}线|this (?:trend)?line/i.test(text))return paired?'linked':'legacy';
  if(isChartEditRequest(text))return 'legacy';
  const method=requestedAnalysisMethod(text,'');
  const draw=!declinesRequestDrawings(text)&&(selectedSchool||!!method.method||method.issue||/画(?:出|一|线|图|个)|绘制|标(?:出|注|记)|\b(?:draw|plot|mark|annotate)\b/i.test(text));
  if(draw)return paired?'mixed':'legacy';
  return 'study';
}
