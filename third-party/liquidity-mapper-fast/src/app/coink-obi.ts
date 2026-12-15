// Coink adaptation of Order Flow Screener's OBIPanel (Apache-2.0).
// Keep its gauge, EMA and canvas history, using this ladder's actual, USD-valued books.
import { language } from './i18n.ts';
import { bookBins, imbalanceOf } from './sound/alert-rules.ts';
import { paletteOf } from './theme.ts';
import type { Store } from './store.ts';
import type { LadderPane } from './panes/ladder-pane.ts';

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
const signed = (v:number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
export function mountImbalance(ladder: LadderPane, store: Store) {
  const zh = language() === 'zh';
  const panel = document.createElement('section');
  panel.className = 'coink-obi';
  panel.innerHTML = `<header>${zh?'挂单失衡':'Book imbalance'} <b>—</b><small>OBI · ±1% USD</small></header>
    <div class="balance"><i></i><em></em></div>
    <div class="readings"><span>${zh?'卖盘':'Ask'}</span><output>—</output><span>${zh?'买盘':'Bid'}</span></div><canvas></canvas>`;
  ladder.root.append(panel);
  const chart = panel.querySelector('canvas')!, ctx = chart.getContext('2d')!;
  const value = panel.querySelector('b')!, ema = panel.querySelector('em')!, dot = panel.querySelector('i')!;
  const totals = panel.querySelector('output')!, gauge = panel.querySelector<HTMLElement>('.balance')!;
  let key = '', last = 0;
  const points: { value:number; smooth:number; time:number; bid:number; ask:number }[] = [];
  function paint() {
    const p = paletteOf(store.state.theme), W = chart.clientWidth, H = chart.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (chart.width !== Math.round(W*dpr) || chart.height !== Math.round(H*dpr)) {
      chart.width = Math.round(W*dpr); chart.height = Math.round(H*dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0,0,W,H);
    const shown = points.slice(-Math.max(10, Math.floor(W/2))), slot = W / Math.max(shown.length-1,1);
    const yOf = (v:number) => 5 + ((1-v)/2)*(H-10), zero = yOf(0);
    ctx.fillStyle=p.line;
    for (const level of [-0.5,0,0.5]) ctx.fillRect(0,Math.round(yOf(level)),W,1);
    ctx.globalAlpha=0.45;
    shown.forEach((snap,i)=>{
      const y=yOf(snap.value);
      ctx.fillStyle=snap.value>=0?p.bid:p.ask;
      ctx.fillRect(i*slot-slot/2, Math.min(y,zero),slot,Math.abs(y-zero));
    });
    ctx.globalAlpha=1; ctx.beginPath();
    shown.forEach(({smooth},i)=>i?ctx.lineTo(i*slot,yOf(smooth)):ctx.moveTo(0,yOf(smooth)));
    ctx.strokeStyle=p.text; ctx.lineWidth=1.25; ctx.stroke();
    chart.onmousemove=e=>{
      const x=shown[Math.round(e.offsetX/slot)];
      chart.title=x?`${new Date(x.time).toLocaleTimeString()} · OBI ${signed(x.value)} · ${compact.format(x.bid)} / ${compact.format(x.ask)} USD`:'';
    };
  }
  function clear() {
    last=0; points.length=0; value.textContent='—'; value.style.color=''; totals.textContent='—'; gauge.style.visibility='hidden'; paint();
  }
  function sample() {
    const s=store.state, frame=s.levels, now=Date.now();
    if (panel.hidden || document.hidden || !panel.clientWidth || !s.connected || s.replay || !frame || !(s.mark.price>0) || Math.abs(now-frame.asOf)>5000 || Math.abs(now-s.mark.asOf)>5000) {
      if (last) clear(); return;
    }
    const ids=ladder.visibleIds().sort();
    const next=[s.marketId,s.scope,...ids].join('|');
    if (key!==next) {key=next; clear();}
    if (last===frame.asOf) return;
    const bins=bookBins(frame,new Set(ids),s.mark.price,0.01);
    if (!(bins.bidTotal+bins.askTotal>0)) {clear(); return;}
    last=frame.asOf;
    const v=imbalanceOf(bins), prev=points.at(-1)?.smooth, smooth=prev===undefined?v:prev+0.15*(v-prev);
    points.push({value:v,smooth,time:last,bid:bins.bidTotal,ask:bins.askTotal});
    if (points.length>600) points.shift();
    gauge.style.visibility=''; dot.style.left=`${(v+1)*50}%`; ema.style.left=`${(smooth+1)*50}%`;
    value.textContent=signed(v); value.style.color=dot.style.background=v>0.2?'var(--bid)':v< -0.2?'var(--ask)':'var(--muted)';
    totals.textContent=`EMA ${signed(smooth)} · ${compact.format(bins.bidTotal)} / ${compact.format(bins.askTotal)}`;
    paint();
  }
  clear(); panel.hidden=true;
  new ResizeObserver(paint).observe(chart);
  let timer:number|undefined;
  return (enabled:boolean)=>{
    panel.hidden=!enabled;
    window.clearInterval(timer); clear();
    if (enabled) {sample(); timer=window.setInterval(sample,300);}
  };
}
