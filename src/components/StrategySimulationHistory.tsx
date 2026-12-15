import React from 'react';
import type { StrategyEvent } from '../../shared/runtime';
import { formatMarketTime } from '../../shared/market-time';

export default function StrategySimulationHistory({ event, currentRevision }: { event: StrategyEvent; currentRevision: number }) {
  const snapshot = event.simulation;
  if (!snapshot) return <section aria-label="未关联版本的旧模拟记录">
    <p className="warning-text">旧模拟未保存规则版本或模拟编号，无法确认对应版本；该记录不代表当前策略结果。</p>
    <span>{event.message}</span>
  </section>;
  const { strategy, result } = snapshot;
  const old = strategy.revision !== currentRevision;
  return <section className="result-evidence" aria-label="历史模拟版本依据">
    <b>历史模拟 · 规则 v{strategy.revision}{old ? `（旧版本，当前为 v${currentRevision}）` : '（当前规则版本）'}</b>
    <p className="note">{old ? '此结果仅属于上面标注的旧规则，不代表当前策略。' : '此记录保留生成时的结果摘要；是否可确认监控，以当前模拟和确认状态为准。'}</p>
    <p>{strategy.name} · {strategy.symbol} · {strategy.interval} · {result.isDemo ? '演示行情 · 仅验证流程' : result.source}</p>
    <p>{result.tradeCount} 笔 · 模拟收益 {result.returnPercent.toFixed(2)}% · 最大回撤 {result.maxDrawdownPercent.toFixed(2)}% · 样本胜率 {result.winRate.toFixed(2)}%</p>
    <details><summary>生成时规则与模拟身份</summary>
      <p>模拟编号：<code>{result.id}</code><br />规则指纹：<code>{result.specHash}</code><br />行情样本指纹：<code>{result.candleHash}</code></p>
      <p>生成时间 {formatMarketTime(result.createdAt, 'snapshot')} · {result.candleCount} 根<br />{formatMarketTime(result.period.from, 'snapshot')} — {formatMarketTime(result.period.to, 'snapshot')}<br />手续费 {result.feeBps} bps</p>
      <p>以下为生成时保存的规则；此处保留摘要，完整策略导出包含本条历史记录。</p>
      <pre>{JSON.stringify(strategy.spec, null, 2)}</pre>
    </details>
  </section>;
}
