import { useMemo, useRef, useState } from 'react';
import { Crosshair, Maximize2, X } from 'lucide-react';
import type { AgentRecord } from '../../shared/agent';
import type { StudyFocus } from '../../shared/market-study';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { useText } from '../../src/language';
import { seriesFor, comparable } from '../../src/ui/terminal/research-data';
const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 10 });
export function ResearchChart({
  agent,
  reveal,
  locate,
}: {
  agent: AgentRecord;
  reveal: (id: string) => void;
  locate: (s: StudyFocus) => void;
}) {
  const t = useText(),
    dialog = useRef<HTMLDialogElement>(null);
  const series = useMemo(() => agent.evidence.map(seriesFor).filter((s) => !!s), [agent.evidence]);
  const [selected, select] = useState(0),
    [hover, setHover] = useState<number>(),
    [tail, setTail] = useState(0);
  const base = series[selected] ?? series[0];
  if (!base) return null;
  const other = series.find((s) => comparable(s, base)),
    list = other ? [base, other] : [base],
    rows = base.points.slice(-tail),
    last = rows.length - 1,
    idx = Math.min(last, hover ?? last);
  const time = (i: number) => formatMarketTime(rows[i].time / 1000, 'candle');
  const lines = list.map((s) => {
    const values = s.points.slice(-tail).map((p) => p.value),
      max = Math.max(...values),
      min = Math.min(...values),
      range = max - min;
    const coords = values.map((v, i) => [(i / last) * 1000, range ? 180 - (160 * (v - min)) / range : 100]);
    const ev = agent.evidence.find((v) => v.id === s.id)!;
    return {
      label: s.oi ? t('持仓量', 'Open interest') : t('收盘价', 'Close'),
      coords,
      values,
      unit: s.unit,
      ev,
      index: agent.evidence.indexOf(ev) + 1,
      color: s.oi ? 'var(--rd-amber)' : 'var(--ui-accent)',
    };
  });
  function content(big: boolean) {
    return (
      <>
        <div className="rd-fig-head">
          <strong>
            {base.market} · {base.interval}
          </strong>
          {series.length > 1 && (
            <select
              aria-label={t('查看序列', 'Series')}
              value={selected}
              onChange={(e) => {
                select(Number(e.target.value));
                setTail(0);
                setHover(undefined);
              }}
            >
              {series.map((s, i) => (
                <option key={s.id} value={i}>
                  [{agent.evidence.findIndex((e) => e.id === s.id) + 1}] {s.oi ? 'OI' : t('价格', 'Price')} ·{' '}
                  {s.interval}
                </option>
              ))}
            </select>
          )}
          {base.points.length > 20 && (
            <button
              type="button"
              onClick={() => {
                setHover(undefined);
                setTail(tail ? 0 : 20);
              }}
            >
              {tail ? t('全部', 'All') : t('近 20 根', 'Last 20')}
            </button>
          )}
          <button
            type="button"
            aria-label={big ? t('关闭', 'Close') : t('放大图表', 'Expand chart')}
            onClick={() => (big ? dialog.current?.close() : dialog.current?.showModal())}
          >
            {big ? <X size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
        <div className="rd-metrics">
          {lines.map((line) => (
            <span key={line.ev.id}>
              <i style={{ background: line.color }} />
              {line.label}{' '}
              <b>
                {number.format(line.values[idx])} {line.unit}
              </b>
            </span>
          ))}
          <small>
            {time(idx)} · {marketTimeZoneLabel}
          </small>
        </div>
        <div
          className="rd-plot"
          role="slider"
          aria-label={t('按方向键查看各期数值', 'Use arrows to inspect data')}
          aria-valuemin={1}
          aria-valuemax={rows.length}
          aria-valuenow={idx + 1}
          aria-valuetext={
            time(idx) + ' ' + lines.map((l) => l.label + ': ' + l.values[idx] + ' ' + l.unit).join(', ')
          }
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              setHover(Math.min(last, Math.max(0, idx + (e.key === 'ArrowLeft' ? -1 : 1))));
            }
          }}
          onPointerLeave={() => setHover(undefined)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover(Math.max(0, Math.min(last, Math.round(((e.clientX - r.left) / r.width) * last))));
          }}
        >
          <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
            {[20, 60, 100, 140, 180].map((y) => (
              <path
                key={y}
                d={`M0 ${y}H1000`}
                stroke="var(--outline)"
                strokeDasharray="4 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {lines.map((l) => (
              <polyline
                key={l.ev.id}
                points={l.coords.map((c) => c.join(',')).join(' ')}
                stroke={l.color}
                strokeWidth="2"
                strokeLinejoin="round"
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <div className="rd-cross" style={{ left: `${(100 * idx) / last}%` }}>
            {lines.map((l) => (
              <i key={l.ev.id} style={{ background: l.color, top: `${l.coords[idx][1] / 2}%` }} />
            ))}
          </div>
        </div>
        <div className="rd-axis">
          <span>{time(0)}</span>
          <span>{time(last)}</span>
        </div>
        <small>
          {t('按开盘时间 · 仅展示快照内数据', 'Bar open time · Snapshot only')}
          {other && t(' · 两组独立刻度', ' · Independent scales')}
        </small>
        <div className="rd-sources">
          {lines.map((l) => (
            <button
              type="button"
              key={l.ev.id}
              onClick={() => {
                if (big) dialog.current?.close();
                reveal(l.ev.id);
              }}
            >
              [{l.index}] {l.ev.source} · {l.label}
            </button>
          ))}
          {lines[0].ev.focus && (
            <button
              type="button"
              onClick={() => {
                if (big) dialog.current?.close();
                locate(lines[0].ev.focus!);
              }}
            >
              <Crosshair size={14} />
              {t('定位看盘', 'Locate')}
            </button>
          )}
        </div>
      </>
    );
  }
  return (
    <figure className="rd-figure">
      {content(false)}
      <dialog
        ref={dialog}
        className="rd-zoom"
        aria-label={t('研究快照', 'Research snapshot')}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div>{content(true)}</div>
      </dialog>
    </figure>
  );
}
