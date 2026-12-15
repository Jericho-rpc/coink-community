import { useEffect, useMemo, useRef, useState } from 'react';
import type { AiDrawing, ChartPoint, ChartReceipt, ChartState } from '../../shared/chart';
import { drawingLabels, fractalSide, type XY } from './ai-drawing-labels';
import { projectArithmeticLine, projectGannFan } from './gann-projection';
import GannBoxDrawing, { gannBoxLabels } from './GannBoxDrawing';
import GannReferenceDrawing, { gannReferenceLabels } from './GannReferenceDrawing';
import { formatPrice } from '../../shared/price-format';
import { drawingSnapshotNote, drawingSnapshotSource } from '../../shared/drawing-provenance';
import { drawingSemantics } from '../../shared/drawing-semantics';
import { chanExcursionWitnesses } from '../../shared/chan-excursion';
import ChanExcursionDrawing from './ChanExcursionDrawing';
import PriceActionDrawing from './PriceActionDrawing';
import { approximateLabelWidth, ChartLabelBudget, LABEL_FONT_SIZE } from './chart-label-layout';

type Phase = 'moving' | 'drawing' | 'committing' | 'completed';
type Playback = { key: string; targets: string[]; index: number; amount: number; phase: Phase };
const ease = (n: number) => n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2;
const mix = (a: XY, b: XY, t: number): XY => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const drawingPlaybackGeometry = (object: AiDrawing) => JSON.stringify({ region: object.region, priceAction: object.priceAction, type: object.type, points: object.points, lineExtent: object.lineExtent, label: object.label, pointLabels: object.pointLabels, comparison: object.comparison, gann: object.gann, gannBox: object.gannBox, gannSquareNine: object.gannSquareNine, gannTimeCycles: object.gannTimeCycles, chanExcursion: object.chanExcursion, color: object.color, status: object.status, fractalKind: object.fractalKind, lineStyle: object.lineStyle, lineWidth: object.lineWidth, hidden: object.hidden });
const geometry = drawingPlaybackGeometry;

export default function AiDrawingPlayback({ state, project, width, height, ready, enabled, animate, replay, speed = 1, paused = false, selectedId, onReceipt, onInspect, timeRange }: {
  state: ChartState; project: (point: ChartPoint) => XY | null; width: number; height: number;
  ready: boolean; enabled: boolean; animate: boolean; replay: number; speed?: number; paused?: boolean;
  selectedId?: string;
  timeRange?: { from: number; to: number };
  onReceipt?: (receipt: ChartReceipt) => void;
  onInspect?: (id: string) => void;
}) {
  const [playback, setPlayback] = useState<Playback>({ key: '', targets: [], index: 0, amount: 1, phase: 'completed' });
  const callbacks = useRef({ onReceipt }); callbacks.current = { onReceipt };
  const pause = useRef(paused); pause.current = paused;
  const previous = useRef<{ scope: string; objects: AiDrawing[]; replay: number }>({ scope: '', objects: [], replay });
  const scope = `${state.sessionId}:${state.symbol}:${state.interval}`;
  const focusScope = `${scope}:${state.runId}:${state.revision}`;
  const [focus, setFocus] = useState<{ scope: string; id: string } | null>(null);
  useEffect(() => { if (selectedId) setFocus({ scope: focusScope, id: selectedId }); }, [selectedId, focusScope]);
  const focusedId = selectedId ?? (focus?.scope === focusScope ? focus.id : undefined);
  const inspect = (id: string) => { setFocus({ scope: focusScope, id }); onInspect?.(id); };
  const [fontRevision, setFontRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const loaded = () => { if (active) setFontRevision(value => value + 1); };
    void document.fonts?.ready.then(loaded);
    document.fonts?.addEventListener('loadingdone', loaded);
    return () => { active = false; document.fonts?.removeEventListener('loadingdone', loaded); };
  }, []);
  const measureText = useMemo(() => {
    const context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    if (context) context.font = `${LABEL_FONT_SIZE}px Inter, "Segoe UI", "Microsoft YaHei", sans-serif`;
    const cache = new Map<string, number>();
    return (text: string) => { if (!cache.has(text)) cache.set(text, context?.measureText(text).width ?? approximateLabelWidth(text)); return cache.get(text)!; };
  }, [fontRevision]);
  const key = `${scope}:${state.runId}:${state.revision}:${JSON.stringify(state.objects)}:${JSON.stringify(state.drawingMethod?.recommendedIds ?? [])}:${replay}`;
  useEffect(() => {
    if (!ready) return;
    const old = previous.current, visible = state.objects.filter(o => !o.hidden);
    const recommended = new Map((state.drawingMethod?.recommendedIds ?? []).map((id, index) => [id, index]));
    const priority = (object: AiDrawing) => object.structureId ? recommended.get(object.structureId) ?? Infinity : Infinity;
    const targets = visible.filter(object => old.scope !== scope || old.replay !== replay || !old.objects.some(item => item.id === object.id && geometry(item) === geometry(object)))
      .sort((a, b) => priority(a) - priority(b));
    const ids = targets.map(o => o.id);
    // Only remember committed shapes. StrictMode and incoming patches may interrupt playback.
    const remember = (count: number) => { previous.current = { scope, replay, objects: structuredClone(state.objects.filter(o => !ids.includes(o.id) || ids.indexOf(o.id) < count)) }; };
    remember(0);
    const completed: Playback = { key, targets: ids, index: ids.length, amount: 1, phase: 'completed' };
    if (!enabled || !animate || matchMedia('(prefers-reduced-motion: reduce)').matches || !targets.length) { remember(ids.length); setPlayback(completed); return; }
    callbacks.current.onReceipt?.({ runId: state.runId, revision: state.revision, count: visible.length, status: 'drawing' });
    setPlayback({ key, targets: ids, index: 0, amount: 0, phase: 'moving' });
    const times = targets.map(o => 220 + Math.min(1400, Math.max(380, (o.points.length - 1) * 230)));
    const ratio = Math.min(1, 12000 / times.reduce((a, b) => a + b, 0)) / Math.max(0.25, Math.min(4, speed));
    let frame = 0, elapsed = 0, last = 0, committed = 0, active = true;
    const tick = (time: number) => {
      if (!active) return;
      // Keep the same elapsed time and partial shape while paused. Changing
      // pause must not restart this effect or mark unfinished objects committed.
      if (pause.current) { last = time; frame = requestAnimationFrame(tick); return; }
      if (last && !document.hidden) elapsed += Math.min(64, time - last);
      last = time;
      let remaining = elapsed / ratio, index = 0;
      while (index < times.length && remaining >= times[index]) remaining -= times[index++];
      if (index > committed) { committed = index; remember(index); }
      if (index === times.length) { setPlayback(completed); return; }
      const moving = 145, committing = 75, drawing = times[index] - moving - committing;
      const phase: Phase = remaining < moving ? 'moving' : remaining < moving + drawing ? 'drawing' : 'committing';
      const amount = phase === 'moving' ? remaining / moving : phase === 'committing' ? 1 : (remaining - moving) / drawing;
      setPlayback({ key, targets: ids, index, amount, phase });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { active = false; cancelAnimationFrame(frame); };
  }, [key, scope, ready, enabled, animate, speed]);
  const playing = playback.key === key && playback.phase !== 'completed';
  const pending = playback.key !== key && animate && enabled ? new Set(state.objects.filter(o => previous.current.scope !== scope || previous.current.replay !== replay || !previous.current.objects.some(p => p.id === o.id && geometry(p) === geometry(o))).map(o => o.id)) : new Set<string>();
  const currentId = playing ? playback.targets[playback.index] : undefined;
  // Point glyphs paint above paths/regions, regardless of server patch order.
  const objects = state.objects.filter(o => !o.hidden).sort((a, b) => Number(Boolean(fractalSide(a))) - Number(Boolean(fractalSide(b))));
  const projected = new Map<string, XY[]>();
  const anchors = new Map<string, XY[]>();
  for (const object of objects) {
    const raw = object.points.map(project);
    if (raw.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
    if (object.chanExcursion && chanExcursionWitnesses(object.chanExcursion).some(witness => {
      const point = project(witness.point);
      return !point || !Number.isFinite(point.x) || !Number.isFinite(point.y);
    })) continue;
    anchors.set(object.id, raw as XY[]);
    // A fractal is one candle extreme, even in a legacy record with a
    // different primitive type. Never project it as a line or price level.
    if (fractalSide(object)) {
      const point = project(object.points[0]);
      if (point) projected.set(object.id, [point]);
      continue;
    }
    if (object.gann) {
      const points = projectGannFan(object, project, width, height);
      if (points.length > 1) projected.set(object.id, points);
      continue;
    }
    if (object.type === 'trend') {
      const points = projectArithmeticLine(object, project, width, height, 0, timeRange);
      if (points.length > 1) projected.set(object.id, points);
      continue;
    }
    const points = object.points.map(project);
    if (points.some(p => !p)) continue;
    projected.set(object.id, object.type === 'horizontal' ? [{ x: 0, y: points[0]!.y }, { x: width, y: points[0]!.y }] : points as XY[]);
  }
  // Scale and pane layout can settle after playback, or become unavailable
  // without changing the drawings. Report the current finite projection rather
  // than keeping the result captured at the end of the animation.
  const projectionStatus = !enabled ? 'hidden' : !ready || !objects.every(object => anchors.has(object.id)) ? 'unavailable' : 'applied';
  useEffect(() => {
    if (ready && animate && enabled && (playback.key !== key || playback.phase !== 'completed')) return;
    callbacks.current.onReceipt?.({ runId: state.runId, revision: state.revision, count: objects.length, status: projectionStatus });
  }, [ready, animate, enabled, playback.key, playback.phase, key, projectionStatus, objects.length]);
  const progressFor = (id: string) => {
    const index = playback.targets.indexOf(id);
    return pending.has(id) ? 0 : !playing || index < 0 || index < playback.index ? 1 : index > playback.index || playback.phase === 'moving' ? 0 : ease(playback.amount);
  };
  // Unpainted future animation targets must not evict captions that the user
  // is currently reading. Finite projection receipts still cover all objects.
  const paintedObjects = objects.filter(object => progressFor(object.id) > 0);
  const budget = new ChartLabelBudget(width, height, measureText);
  const labels = drawingLabels(paintedObjects, projected, width, height, anchors, state, { budget, focusedId });
  const detailObjects = [...paintedObjects].sort((a, b) => Number(b.id === focusedId) - Number(a.id === focusedId) || a.id.localeCompare(b.id));
  const referenceLabels = gannReferenceLabels(detailObjects, project, width, height, [...labels.values()], budget);
  const boxLabels = gannBoxLabels(detailObjects, project, width, height, budget);
  const collapsed = [...budget.collapsed.values()], detailId = collapsed[0]?.objectId ?? focusedId ?? objects[0]?.id;
  const detailText = (collapsed.length ? [`收起 ${collapsed.length} 处 · 查看依据`, `收起 ${collapsed.length} 处 · 依据`, `依据 · ${collapsed.length} 处`] : ['查看图形依据', '图形依据'])
    .find(text => budget.textWidth(text) + 8 <= width - 8) ?? '依据';
  const detailWidth = Math.min(width - 8, Math.max(96, budget.textWidth(detailText) + 8));
  let cursor: XY | undefined;
  return <g className="mc-ai-objects" data-run-id={state.runId} data-revision={state.revision} data-playback={playing ? paused ? 'paused' : playback.phase : 'completed'} data-playback-object={currentId} data-playback-amount={playing ? playback.amount : 1}>
    {objects.map(object => {
      const points = projected.get(object.id); if (!points?.length) return null;
      const vertices = anchors.get(object.id)!;
      const amount = progressFor(object.id);
      if (object.id === currentId && playback.phase === 'moving') cursor = mix(projected.get(playback.targets[playback.index - 1])?.at(-1) ?? { x: Math.max(0, points[0].x - 24), y: points[0].y - 16 }, points[0], ease(playback.amount));
      if (amount <= 0) return null;
      const color = /^#[0-9a-f]{6}$/i.test(object.color) ? object.color : '#5277d5';
      const dashed = object.lineStyle ? object.lineStyle === 'dashed' : object.status === 'tentative', lineWidth = object.lineWidth ?? 1.6;
      const a = points[0], b = points.at(-1)!;
      const side = fractalSide(object);
      const part = amount * Math.max(1, points.length - 1), segment = Math.min(points.length - 2, Math.floor(part));
      const tip = points.length < 2 ? a : mix(points[segment], points[segment + 1], Math.min(1, part - segment));
      if (object.id === currentId && playback.phase !== 'moving') {
        if (object.type === 'rectangle') {
          const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
          let distance = amount * 2 * (Math.abs(b.x - a.x) + Math.abs(b.y - a.y));
          cursor = a;
          for (let n = 0; n < 4; n++) {
            const length = Math.hypot(corners[n + 1].x - corners[n].x, corners[n + 1].y - corners[n].y);
            if (distance <= length || n === 3) { cursor = mix(corners[n], corners[n + 1], length ? Math.min(1, distance / length) : 0); break; }
            distance -= length;
          }
        } else cursor = tip;
      }
      const label = labels.get(object.id);
      const sourceNote = drawingSnapshotNote(state, object);
      const semantics = drawingSemantics(state, object, enabled), displayNumber = state.objects.findIndex(item => item.id === object.id) + 1;
      const tooltip = `A${displayNumber} · ${object.label}\n${semantics.description}` + (sourceNote ? '\n' + sourceNote : '') + (object.explanation ? '\n' + object.explanation : '');
      return <g key={object.id} role="group" aria-label={tooltip} data-drawing-id={object.id} data-drawing-type={object.type} data-line-extent={object.type==='horizontal'?'infinite':object.type==='trend'?object.lineExtent??'segment':undefined} data-category={object.category} data-label={object.label} data-evidence-source={drawingSnapshotSource(state,object).status}>
        <title>{tooltip}</title>
        {amount === 1 && object.elliott?.triangle && [object.elliott.triangle.ac, object.elliott.triangle.bd].map((line, i) => {
          const ends = line.map(project);
          if (ends.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
          return <polyline key={i} data-elliott-guide={i ? 'BD' : 'AC'} points={ends.map(p => `${p!.x},${p!.y}`).join(' ')} fill="none" stroke={color} strokeWidth="1" strokeDasharray="3 4" opacity="0.55"/>;
        })}
        {amount === 1 && object.elliott?.diagonal && [object.elliott.diagonal.oneThree, object.elliott.diagonal.twoFour].map((line, i) => {
          const path = projectArithmeticLine({ points: line }, project, width, height);
          if (path.length < 2) return null;
          return <polyline key={i} data-elliott-diagonal-guide={i ? '2-4' : '1-3'} points={path.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color} strokeWidth="1" strokeDasharray="3 4" opacity="0.6"/>;
        })}
        {side && a.x >= 0 && a.x <= width && a.y >= 0 && a.y <= height && <g data-ai-fractal={side} data-anchor-x={a.x} data-anchor-y={a.y} pointerEvents="visiblePainted" opacity={Math.min(1, amount * 3)}>
          <title>{tooltip + ' · ' + formatPrice(object.points[0].price)}</title>
          <path d={side === 'top' ? `M${a.x - 4},${a.y - 9} L${a.x + 4},${a.y - 9} L${a.x},${a.y - 3} Z` : `M${a.x - 4},${a.y + 9} L${a.x + 4},${a.y + 9} L${a.x},${a.y + 3} Z`} fill={color} stroke="var(--ai-label-bg, #fff)" strokeWidth="0.8"/>
        </g>}
        {!side && (object.gannSquareNine || object.gannTimeCycles ? <GannReferenceDrawing object={object} project={project} width={width} height={height} color={color} lineWidth={lineWidth} dashed={dashed} amount={amount} labels={referenceLabels} quote={drawingSnapshotSource(state, object).status === 'current' ? state.snapshot.market?.quote : undefined}/> : object.gannBox ? <GannBoxDrawing geometry={object.gannBox} objectId={object.id} project={project} width={width} height={height} color={color} lineWidth={lineWidth} dashed={dashed} amount={amount} labels={boxLabels}/> : object.type === 'rectangle' ? <>
          <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={color} fillOpacity={amount * 0.1}/>
          <path d={`M${a.x},${a.y} H${b.x} V${b.y} H${a.x} Z`} pathLength={amount < 1 ? 1 : undefined} fill="none" stroke={color} strokeWidth={lineWidth} strokeDasharray={amount < 1 ? '1' : dashed ? '5 3' : undefined} strokeDashoffset={amount < 1 ? 1 - amount : 0}/>
        </> : object.type !== 'text' && <polyline points={[...points.slice(0, Math.max(1, segment + 1)), tip].map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color} strokeWidth={lineWidth} strokeDasharray={dashed ? '5 3' : undefined} strokeLinejoin="round"/>)}
        {!side && object.type === 'arrow' && amount === 1 && <path d={`M${b.x - 8},${b.y - 4} L${b.x},${b.y} L${b.x - 8},${b.y + 4}`} transform={`rotate(${Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI} ${b.x} ${b.y})`} stroke={color} fill="none" strokeWidth={lineWidth}/>}
        {!side && object.pointLabels?.length === vertices.length && vertices.map((point, i) => {
          if (!object.pointLabels![i] || point.x < 0 || point.x > width || point.y < 0 || point.y > height || amount < i / Math.max(1, vertices.length - 1)) return null;
          const vertexLabel = labels.get(`${object.id}:point:${i}`);
          return <g key={i} data-ai-vertex={object.pointLabels![i]} data-anchor-x={point.x} data-anchor-y={point.y} pointerEvents="visiblePainted">
            <title>{`${object.pointLabels![i]} · ${formatPrice(object.points[i].price)}${sourceNote ? '\n' + sourceNote : ''}`}</title>
            <circle cx={point.x} cy={point.y} r="2.4" fill="var(--ai-label-bg, #fff)" stroke={color} strokeWidth="1.2"/>
            {vertexLabel && <><rect x={vertexLabel.x} y={vertexLabel.y - 14} width={vertexLabel.width} height={20} rx={3} fill="var(--ai-label-bg, #fff)" fillOpacity="0.92"/><text x={vertexLabel.x + 5} y={vertexLabel.y} fill={color} fontSize={LABEL_FONT_SIZE}>{vertexLabel.text}</text></>}
          </g>;
        })}
        {amount === 1 && object.chanExcursion && <ChanExcursionDrawing geometry={object.chanExcursion} project={project} width={width} height={height} color={color}/>}
        {amount === 1 && object.priceAction && <PriceActionDrawing geometry={object.priceAction} project={project} color={color}/>}
        {label && <g opacity={Math.min(1, amount * 3)} data-ai-label={object.id} data-anchor-x={label.anchor.x} data-anchor-y={label.anchor.y} pointerEvents="visiblePainted"
          className={onInspect && amount === 1 ? 'mc-ai-inspect' : undefined} role={onInspect && amount === 1 ? 'button' : undefined} tabIndex={onInspect && amount === 1 ? 0 : undefined}
          aria-label={onInspect && amount === 1 ? `查看 A${displayNumber} 图形依据：${object.label || object.type} · ${semantics.description}` : undefined}
          onFocus={onInspect && amount === 1 ? () => setFocus({ scope: focusScope, id: object.id }) : undefined}
          onPointerDown={onInspect ? event => event.stopPropagation() : undefined}
          onClick={onInspect && amount === 1 ? event => { event.stopPropagation(); inspect(object.id); } : undefined}
          onKeyDown={onInspect && amount === 1 ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); inspect(object.id); } } : undefined}>
          <title>{tooltip}</title>
          {onInspect && amount === 1 && <rect className="mc-ai-inspect-hit" x={label.x} y={label.y - 20} width={label.width} height={32} rx={3} fill="transparent" pointerEvents="all"/>}
          {!side && <rect x={label.x} y={label.y - 14} width={label.width} height={20} rx={3} fill="var(--ai-label-bg, #fff)" fillOpacity="0.92"/>}
          <text x={label.x + 5} y={label.y} fill={color} fontSize={LABEL_FONT_SIZE} stroke={side ? 'var(--ai-label-bg, #fff)' : undefined} strokeWidth={side ? 2 : undefined} paintOrder={side ? 'stroke' : undefined} strokeLinejoin={side ? 'round' : undefined}>{[...label.text].slice(0, Math.ceil(amount * [...label.text].length)).join('')}</text>
        </g>}
      </g>;
    })}
    {cursor && enabled && <g pointerEvents="none"><circle cx={cursor.x} cy={cursor.y} r="8" fill="#5277d5" opacity="0.14"/><circle cx={cursor.x} cy={cursor.y} r="3.5" fill="#5277d5" stroke="#fff" strokeWidth="1.5"/></g>}
    {enabled && ready && detailId && width >= 120 && height >= 80 && <g className="mc-ai-density" data-collapsed-labels={collapsed.length} role={onInspect ? 'button' : undefined} tabIndex={onInspect ? 0 : undefined}
      aria-label={`${collapsed.length ? `收起 ${collapsed.length} 处文字标签；` : ''}查看全部 ${state.objects.length} 个图形的完整依据`}
      pointerEvents={onInspect ? 'all' : 'none'} onPointerDown={onInspect ? event => event.stopPropagation() : undefined}
      onClick={onInspect ? event => { event.stopPropagation(); inspect(detailId); } : undefined}
      onKeyDown={onInspect ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); inspect(detailId); } } : undefined}>
      <title>拥挤时只收起文字，原始坐标和图形不变；在依据窗口选择任意图形查看完整名称和条件。</title>
      <rect x={4} y={height - 36} width={detailWidth} height={32} rx={5} fill="var(--ai-label-bg,#fff)" fillOpacity={.96} stroke="var(--mc-border,#94a3b8)" strokeWidth={1}/><text x={12} y={height - 15} fontSize={LABEL_FONT_SIZE} fill="var(--mc-text,#5277d5)" fontFamily={'Inter,"Segoe UI","Microsoft YaHei",sans-serif'}>{detailText}</text>
    </g>}
  </g>;
}
