import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, FlaskConical, Play } from 'lucide-react';
import { api, money, price, SYMBOLS } from '../api';
import { backtestRules, readBacktestResult, type BacktestRequest, type BacktestResult } from '../backtest-response';
import { formatMarketTime ,marketTimeZoneLabel} from '../../shared/market-time';
import { Field, Spinner, Stat } from './UI';

export default function RuleBacktest({ symbol, interval, toast }: { symbol: string; interval: string; toast: (message: string) => void }) {
  const [strategy, setStrategy] = useState<BacktestRequest['strategy']>('ema_cross');
  const [pair, setPair] = useState(symbol), [timeframe, setTimeframe] = useState(interval);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [result, setResult] = useState<BacktestResult | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  const changed = () => { setResult(null); setError(''); };
  const run = async () => {
    if (pending.current) return;
    const controller = new AbortController(); pending.current = controller;
    const input = { symbol: pair, interval: timeframe, strategy, initialBalance: 10000, feePercent: .1 };
    setBusy(true); setError(''); setResult(null);
    try {
      const value = readBacktestResult(await api('/backtest', { method: 'POST', body: JSON.stringify(input), signal: controller.signal }), input);
      if (pending.current === controller) setResult(value);
    } catch (cause) { if (!controller.signal.aborted && pending.current === controller) { setError((cause as Error).message); toast((cause as Error).message); } }
    finally { if (pending.current === controller) { pending.current = null; setBusy(false); } }
  };
  const values = result?.equity.map(row => row.value) ?? [], low = Math.min(...values), high = Math.max(...values);
  const points = values.map((value, index) => `${index / Math.max(1, values.length - 1) * 1000},${160 - (value - low) / (high - low || 1) * 140}`).join(' ');
  return <div className="management-page strategy-page">
    <div className="page-heading"><div><h1>历史规则检验</h1><p>检验明确的交易规则，核对资金曲线、费用和逐笔成交。</p></div><span className="outline-label"><FlaskConical size={14} />研究模式</span></div>
    <div className="strategy-main">
      <section className="panel backtest-config"><header><div><FlaskConical size={19} /><h2>EMA / RSI 规则检验</h2></div><span className="tiny-tag">OHLCV</span></header>
        <p>检验 EMA 交叉或 RSI 反转规则。图表分析在「专业看盘 → AI 分析」中打开。</p>
        <div className="backtest-controls">
          <Field label="检验规则"><select disabled={busy} value={strategy} onChange={event => { setStrategy(event.target.value as BacktestRequest['strategy']); changed(); }}>{Object.entries(backtestRules).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="交易对"><select disabled={busy} value={pair} onChange={event => { setPair(event.target.value); changed(); }}>{SYMBOLS.map(value => <option key={value}>{value}</option>)}</select></Field>
          <Field label="K 线周期"><select disabled={busy} value={timeframe} onChange={event => { setTimeframe(event.target.value); changed(); }}>{['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'].map(value => <option key={value}>{value}</option>)}</select></Field>
          <button className="button primary" onClick={() => void run()} disabled={busy}>{busy ? <Spinner /> : <Play size={14} />}{busy ? '检验中…' : '运行历史检验'}</button>
        </div>
        <small>参考本金 10,000 USDT · 单边手续费 0.1% · 最多 1,000 根 K 线 · 仅现货做多</small>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
      {result ? <>
        <div className={'info-strip ' + (result.isDemo ? 'warning' : '')}><Activity size={15} /><span>{result.symbol} · {result.interval} · {backtestRules[result.strategy]} · {result.isDemo ? '演示数据检验' : `数据来源：${result.source}`} · {result.candleCount} 根已收盘 K 线<br />{formatMarketTime(result.period.from, 'snapshot')} — {formatMarketTime(result.period.to, 'snapshot')} {marketTimeZoneLabel}</span></div>
        <div className="stats-grid">
          <Stat label="总收益率" value={money(result.metrics.totalReturn) + '%'} positive={result.metrics.totalReturn >= 0} />
          <Stat label="最大回撤" value={money(result.metrics.maxDrawdown) + '%'} positive={false} />
          <Stat label="样本胜率" value={result.trades.length ? money(result.metrics.winRate) + '%' : '—'} sub={`${result.trades.length} 笔成交`} />
          <Stat label="盈亏因子" value={!result.trades.length ? '无成交' : result.metrics.profitFactor === null ? '无亏损样本' : money(result.metrics.profitFactor)} />
        </div>
        <section className="panel equity-panel"><h3>资金曲线 <small>已计入买卖手续费</small></h3><svg viewBox="0 0 1000 185" role="img" aria-label="回测资金曲线"><polyline points={points} fill="none" stroke="#289b81" strokeWidth="2" /></svg></section>
        <div className="table-wrap"><table><thead><tr><th>方向</th><th>入场时间 ({marketTimeZoneLabel})</th><th>入场 → 出场</th><th>数量 / 费用</th><th>净盈亏</th><th>出场原因</th></tr></thead><tbody>{result.trades.slice(-30).reverse().map((trade, index) => <tr key={index}><td>做多</td><td>{formatMarketTime(trade.entryTime)}</td><td>{price(trade.entry)} → {price(trade.exit)}</td><td>{String(trade.quantity)}<small>费用 {price(trade.fees)} USDT</small></td><td className={trade.pnl >= 0 ? 'positive' : 'negative'}>{money(trade.pnl)}</td><td>{trade.reason}</td></tr>)}</tbody></table>{!result.trades.length && <p className="note">本区间没有触发规则成交，资金保持参考本金。</p>}</div>
        {result.trades.length > 30 && <p className="note">共 {result.trades.length} 笔成交，表格展示最近 30 笔，统计包含全部成交。</p>}
        {result.warning && <p className="note">{result.warning}</p>}
        {result.assumptions.map((value, index) => <p className="note" key={index}>{value}</p>)}
      </> : !busy && !error && <div className="backtest-placeholder"><div className="lab-glyph"><FlaskConical size={35} strokeWidth={1} /></div><h2>用明确规则审阅历史样本。</h2><p>选择规则、交易对与周期，运行后显示对应结果。<br />调整参数后需重新运行；历史表现不预示未来。</p><div><span>行情样本</span><ArrowRight size={14} /><span>透明规则</span><ArrowRight size={14} /><span>可审阅结果</span></div></div>}
    </div>
  </div>;
}
