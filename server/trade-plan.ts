import { readTradeRequest, type TradeRequest } from '../shared/trade-request.ts';
import { calculatePlan } from '../shared/plan-calculation.ts';
import { sizePlanRisk } from '../shared/plan-figures.ts';
import { formatPrice, formatMarketPrice } from '../shared/price-format.ts';
import { RuntimeError } from './runtime-error.ts';
import type { Analysis, Settings } from '../shared/types.ts';

export function applyTradeRequest(analysis: Analysis, message: string, settings: Pick<Settings,'accountBalance'|'riskPercent'> | null, frozenAssumptions?: import('../shared/trade-request.ts').TradeAssumptions) {
  if (analysis.intent !== 'strategy') return;
  const request: TradeRequest = frozenAssumptions ? {...frozenAssumptions,requested:true} : readTradeRequest(message, true);
  if (request.issue) throw new RuntimeError(400,'ambiguous_trade_parameters',request.issue);
  const trade = analysis.trade;
  if (!trade || !settings) return;
  const {requested: _requested, issue: _issue, ...assumptions} = request;
  const gap = Math.abs(trade.entry-trade.stopLoss), sign = trade.direction==='long'?1:-1;
  const entry = request.entry ?? trade.entry, stopLoss = request.stopLoss ?? entry-sign*gap;
  const actualGap = Math.abs(entry-stopLoss), takeProfits = request.takeProfits ?? [1,2,3].map((r,i)=>({price:entry+sign*actualGap*r,allocation:[.3,.4,.3][i]}));
  const params = {...trade,entry,stopLoss,takeProfits,takeProfit:(takeProfits[1]??takeProfits[0]).price,roundTripCostBps:null};
  const sized = sizePlanRisk(params,settings.accountBalance,settings.riskPercent);
  const calculation = sized && calculatePlan({...params,quantity:sized.quantity});
  if (!sized || !calculation) throw new RuntimeError(400,'invalid_trade_parameters','假设计划的止损须在亏损方向，目标须沿盈利方向递进，所有价位及计算金额须有效。未用默认值替换这些条件。');
  Object.assign(trade,params,{quantity:sized.quantity,riskAmount:calculation.grossRisk,notional:calculation.notional,riskReward:calculation.referenceGrossRiskReward,calculation,assumptions});
  if (request.entry !== undefined || request.stopLoss !== undefined || request.takeProfits) {
    trade.basis = `用户指定条件的假设测算；原方法判断仍为${analysis.bias==='bullish'?'偏多':analysis.bias==='bearish'?'偏空':'中性'}，并未确认此方向或入场。入场${request.entry!==undefined?'来自用户指定 '+formatPrice(entry):'采用冻结行情参考价'}；止损${request.stopLoss!==undefined?'来自用户指定 '+formatPrice(stopLoss):'沿用规则波动距离'}。${request.takeProfits?'止盈采用用户指定价位':'未指定止盈，按止损距离的1/2/3倍测算'}；${request.allocationSource==='user'?'分配比例来自用户':'未指定比例时，一档100%、两档各50%、三档30%/40%/30%'}。假设价位不是当前市场成交价或流派目标。`;
  }
}

export function tradePlanMarkdown(analysis: Analysis): string {
  const trade=analysis.trade,c=trade?.calculation;
  if (!trade || !c) return '';
  const price=(value:number)=>formatMarketPrice(value,analysis.observation?.priceScale);
  return ['### 冻结计划数值',
    `${trade.directionSource==='user-request'?'用户假设':'方法条件预案'} · ${trade.direction==='long'?'做多':'做空'} · 原方法${analysis.bias==='bullish'?'偏多':analysis.bias==='bearish'?'偏空':'中性'}；未确认入场。`,
    `参考入场价 ${price(trade.entry)}；参考止损价 ${price(trade.stopLoss)}；计划数量 ${formatPrice(trade.quantity)}；计划名义金额 ${formatPrice(c.notional)} USDT。`,
    ...c.targets.map((tp,i)=>`- 目标${i+1} ${price(tp.price)}；分配 ${formatPrice(tp.allocation*100)}%；数量 ${formatPrice(tp.quantity)}；${tp.netR===null?'毛R '+formatPrice(tp.grossR):'净R '+formatPrice(tp.netR)}。`),
    `预计止损${c.netRisk===null?'毛风险':'含成本亏损'} ${formatPrice(c.netRisk??c.grossRisk)} USDT；目标${c.targets.length>1?'2':'1'}${c.referenceNetRiskReward===null?'毛':'净'}盈亏比 ${formatPrice(c.referenceNetRiskReward??c.referenceGrossRiskReward)}R；全部目标按原始数量分配的加权${c.netRiskReward===null?'毛':'净'}盈亏比 ${formatPrice(c.netRiskReward??c.grossRiskReward)}R。`,
    c.unitCost===null?'费用与滑点未提供；净收益及净盈亏比未知。':`往返费用与滑点按入场名义金额估计 ${formatPrice(c.roundTripCostBps!)} bps，预估往返成本 ${formatPrice(c.unitCost*trade.quantity)} USDT；全部目标净收益 ${formatPrice(c.netReward!)} USDT。未含资金费、跳空和实际成交费用。`,
    trade.basis??'',
  ].filter(Boolean).join('\n\n');
}
