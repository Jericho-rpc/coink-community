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
// Only complete, standalone product questions. A second clause may need live data.
export function assistantInfoIntent(input:string){
  const q=input.normalize('NFKC').trim().replace(/[。.!！?？~～]+$/u,'').trim().toLowerCase();
  const cn=q.replace(/\s+/g,'').replace(/^(?:你好[,，]?|请问一下[,，]?|请问[,，]?|告诉我[,，]?)/,'').replace(/(?:呀|吗|啊|呢|吧)$/,'');
  if(/^(?:(?:你|你们|我|系统|本次|这里|当前对话|这个对话|现在|当前|目前)?(?:目前|现在|当前|正在|默认|实际)?(?:是|用|使用|调用|接入|运行|选择|选中|配置|连接|基于|使用的是|用的是|调用的是|接入的是|选中的是|配置的是|选择的是|用的|使用的|调用的|的)?(?:什么|哪个|哪种|哪款|哪一个|哪一款)(?:ai|大语言|语言|大|ai大)?模型(?:在回答|版本)?|(?:你|我|当前|现在|目前|本次|系统|你当前|当前使用|现在使用|当前用|现在用|我用|你用|你使用|我使用)(?:的)?(?:ai|大)?模型(?:名|名称|版本)?(?:是|叫)(?:什么|哪个|哪款)|你是谁)$/.test(cn)||/^(?:who are you|(?:what|which) (?:ai |language )?model (?:are you(?: using| running)?|am i using|is (?:active|selected|this)|do you use)|what(?:'s| is) (?:your|the current|my) model(?: name)?)$/.test(q))return 'identity';
  if(/^(?:你好|您好|嗨|哈喽|早上好|晚上好|在吗|hi|hello|hey)$/.test(q))return 'hello';
  if(/^(?:你能做什么|你可以做什么|你有哪些功能|你能干什么|你能帮我做什么|你能做啥|怎么用|what can you do|help)$/.test(q))return 'help';
  if(/^(?:谢谢|谢谢你|多谢|thanks|thank you)$/.test(q))return 'thanks';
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
