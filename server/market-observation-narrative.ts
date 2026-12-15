import type { Analysis } from '../shared/types.ts';

export const marketObservationInstruction = 'observation是本轮行情口径：quote是交易所报价或窗口参考，reference是末根K线参考价，closed是最近连续已收盘窗口，三者可能不同。analysis.price仅为reference.price，不能当作ticker报价。未收盘末根不得称已收盘确认；历史已确认结构必须说明其历史范围。indicators的null表示样本不足或无定义，绝不能以0、现价或推测值填充。requestedIndicators逐项给出用户请求均线及实际可用性，不足时回答其余可用问题。成交量缺失不等于真实0，连续窗口没有正成交量时VWAP无定义，禁止量价确认。结构不跨缺口；短样本中性局部观察不能冒称完整流派分析或计划。';

/** Finite contradiction checks. This does not certify arbitrary model prose. */
export function marketObservationNarrativeIssues(content:string,analysis:Analysis):string[] {
  const o=analysis.observation;if(!o)return [];
  const issues=new Set<string>();
  const text=content.replace(/[*_`]/g,'');
  if(!o.reference.closed && /(?:最后一根|末根|这根|该根|当前K线)[^。；;!?\n]{0,25}(?:尚未|还未|未|没有)收盘(?:[，,\s]*)(?:但是|但)[^。；;!?\n]{0,60}收盘确认(?:已经|已)(?:成立|完成)/.test(text))
    issues.add('末根K线尚未收盘，与后续“收盘确认已经成立”相矛盾；必须撤回当前末根的收盘确认。');
  for(const raw of text.split(/[。；;!?！？\n]|但是|但|\bbut\b/i)) {
    const clause=raw.replace(/(?:不能|不可|不(?:代表|等于|要|应|进行|计算|生成|确认|提供|作|做|建议|认为)|没有|尚未|未能|未|尚不)[^，,。；;!?\n]*/g,'')
      .replace(/\b(?:not|never|cannot|don't|do not|no)\b[^,.;!?\n]*/gi,'');
    if(!o.reference.closed && /(?:(?:当前|目前|现在|最新)(?:这|那)?(?:一)?根?(?:K线|蜡烛)|(?:这|该)(?:一)?根(?:K线)?|末根(?:K线)?|该K线|\b(?:current|latest|forming)\s+candle\b)[^，,。；;!?\n]{0,40}(?:已(?:经)?(?:完成)?收盘|完成(?:了)?收盘|收盘确认(?:已经|已)?(?:成立|完成)|\b(?:closed|confirmed close)\b)/i.test(clause)
      || !o.reference.closed && /(?:这根|该根|末根|当前K线)[^。；;!?\n]{0,25}尚未收盘(?:但是|但)[^。；;!?\n]{0,10}收盘确认(?:已经|已)(?:成立|完成)/.test(text)) issues.add('末根K线尚未收盘，不能声称这根K线已收盘确认突破或指标。区分历史收盘依据与当前形成中观察。');
    if(o.closed.bars<50 && /(?:已(?:经)?完成|完整)(?:了)?[^。；;!?\n]{0,10}(?:结构分析|流派分析|趋势确认)/.test(clause)) issues.add('连续已收盘样本不足50根，本轮只有局部观察，不能声称完成完整结构分析。');
    const requested=analysis.requestedIndicators??[];
    for(const row of requested.filter(r=>r.value===null)) {
      const name=`(?:(?:EMA|SMA|MA)\\s*\\(?\\s*${row.period}\\s*\\)?|${row.period}\\s*(?:周期|根|日)?\\s*(?:指数)?(?:移动平均线|均线))`;
      if(new RegExp(name+'\\s*(?:当前)?(?:数值|值|价格)?\\s*(?:=|:|：|位于|为|是|达到|约(?:为)?)\\s*[+-]?(?:\\d|\\.)','i').test(clause)
        || new RegExp('(?:已(?:经)?(?:计算|算出)|计算出)\\s*'+name,'i').test(clause)
        || new RegExp(name+'\\s*(?:已(?:经)?|目前|当前)?(?:向上|向下|上穿|下穿|走高|走低|拐头)','i').test(clause)) issues.add(`${row.name}不可用，禁止编造其数值、已算出或方向状态；保留其他可用行情问题的回答。`);
    }
    for(const row of requested.filter(r=>r.value!==null)) {
      const label=row.kind==='EMA'?'EMA':'(?:SMA|MA)',name=`(?:${label}\\s*\\(?\\s*${row.period}\\s*\\)?|${row.period}\\s*(?:周期|根|日)?\\s*${row.kind==='EMA'?'指数':''}(?:移动平均线|均线))`;
      const re=new RegExp(name+'\\s*(?:当前)?(?:数值|值|价格)?\\s*(?:=|:|：|位于|为|是|达到|约(?:为)?)\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?)','gi');
      for(const match of clause.matchAll(re)) {
        const token=match[1],actual=Number(token),[mantissa,exponent='0']=token.toLowerCase().split('e'),digits=mantissa.split('.')[1]?.length??0;
        const roundingUnit=10**(Number(exponent)-digits),expected=row.value!;
        if(!Number.isFinite(actual)||actual<=0||Math.abs(actual-expected)>Math.max(Math.abs(expected)*1e-9,roundingUnit*.500001))
          issues.add(`${row.name}正文数值与本轮连续已收盘窗口的确定性计算不符；不得改写成另一份行情或形成中指标。`);
      }
    }
    if(!o.volume.vwapAvailable && /\bVWAP\s*(?:数值|值|价格)?\s*(?:=|:|：|为|是|达到|约(?:为)?)\s*[+-]?(?:\d|\.)/i.test(clause)) issues.add('该连续已收盘窗口的VWAP无定义或缺少完整量依据，不能给出数值。');
    if((o.volume.status==='missing'||!o.volume.positiveBars) && /(?:放量|缩量|量价|成交量)[^。；;!?\n]{0,20}(?:确认|证实|验证)(?:了)?(?:突破|上涨|下跌|趋势|反转)|(?:量价齐升|放量突破)/.test(clause)) issues.add('当前成交量依据不足以确认量价信号，已知零量也不能支持放量突破。');
  }
  return [...issues];
}
