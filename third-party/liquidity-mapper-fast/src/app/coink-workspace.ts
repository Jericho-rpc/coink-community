import './coink-news-marker.css';
import { historyHint } from './coink-history-status.ts';
import {DrawingLayer} from './coink-drawings.ts';
import {switchLanguage} from './i18n-load.ts';
import { THEMES, THEME_OPTIONS, isLightTheme, type Theme } from '../../../order-flow-screener/lib/theme.ts';
import { TERMINAL_CHANNEL, type TerminalFrame, type TerminalLine, type TerminalTrade, type TerminalEvents,type VenueComparison } from '../../../../shared/terminal-feed.ts';
import {marketIds} from './scope.ts';
import { BrowserSource } from './browser-source.ts';
import { instrumentIdFor } from '../shared/coins.ts';
import type { CoinChoice } from './coin.ts';
import { exchangeRtt } from './coink-rtt.ts';
import { TIMEFRAMES, type Hub } from './hub.ts';
import { themeChange, type Store } from './store.ts';
import { PALETTES, paletteOf, mixHex } from './theme.ts';
import type { HeatPane } from './panes/heat-pane.ts';
import type { LadderPane } from './panes/ladder-pane.ts';
import { mountImbalance } from './coink-obi.ts';
import { language } from './i18n.ts';
import {studyReader} from './coink-study.ts';
import type {StudyFocus} from '../../../../shared/market-study.ts';
import {projectResearch} from '../../../../shared/research-overlay.ts';

const embedded = () => parent !== window && window.name.startsWith('coink-map:');
function palette(theme:unknown) {
  const name:Theme = THEME_OPTIONS.find(o=>o.value===theme)?.value ?? 'dark';
  const t=THEMES[name], id=name==='dark'?'obsidian':`coink-${name}`;
  const bg=t['--bg-panel'], bid=t['--buy'], ask=t['--sell'];
  PALETTES[id] = {label:name, frame:'editor',dark:!isLightTheme(name),bg,panel:t['--bg-panel-alt'],text:t['--text-primary'],muted:t['--text-secondary'],
    line:t['--border'],accent:t['--accent'],ui:t['--vwap'],bid,ask,bidSoft:mixHex(bg,bid,0.24),askSoft:mixHex(bg,ask,0.24),
    candleUp:bid,candleDown:ask,poc:t['--poc'],level:t['--text-secondary'],vwap:t['--vwap']};
  return id;
}
export function prepareTerminal(store: Store, params:URLSearchParams, choice:CoinChoice) {
  if (!embedded()) return;
  const venue=params.get('venue'), interval=params.get('tf');
  // Extra SDK markets aren't in the original coin catalogue. Hub.start also
  // requires an exact match in this coin's boot list before selecting one.
  const requested=params.get('instrument');
  const restored=venue && /^(gateio|htx|kucoin|kraken)(spot)?$/.test(venue) && requested?.startsWith(venue+':') && /^[a-z]+:[a-zA-Z0-9_/-]{2,32}$/.test(requested) ? requested : null;
  const id=venue && !choice.notice ? instrumentIdFor(venue,choice.coin)??restored : null;
  Object.assign(store.state, themeChange(store.state,palette(params.get('palette')),true));
  if (id) store.state.marketId=id;
  if (interval && Object.hasOwn(TIMEFRAMES,interval)) store.state.timeframe=interval;
  // Initial selection must not override a later in-frame coin or timeframe change.
  const url=new URL(location.href);
  for (const key of ['venue','instrument','tf']) url.searchParams.delete(key);
  history.replaceState(history.state,'',url);
}

export function connectTerminal(store:Store, heat:HeatPane, ladder:LadderPane, hub:Hub, revealChart:()=>void) {
  if (!embedded()) return;
  hub.exactMarket=true;
  const setObi=mountImbalance(ladder,store);
  const roundTrip=exchangeRtt();
  const toolbar=document.querySelector<HTMLElement>('#app > .toolbar');
  let obi=false, lines:TerminalLine[]=[], lineKey='', lastSent=0;
  const key=()=>`${store.state.marketId}|${store.state.timeframe}`;
  const reader=studyReader(store,hub);
  let focus:StudyFocus|undefined,newsFocus:StudyFocus|undefined,picking=false,originX:number|undefined;
  const clearPin=document.createElement('button');
  clearPin.type='button';clearPin.className='coink-news-pin';clearPin.hidden=true;
  const syncNewsPin=()=>{
    const zh=language()==='zh';
    clearPin.textContent=zh?'清除新闻定位':'Clear news marker';
    clearPin.title=zh?'清除新闻定位（Esc）':'Clear news marker (Esc)';
    clearPin.hidden=!newsFocus;
  };
  const clearNewsFocus=()=>{if(!newsFocus)return;newsFocus=undefined;syncNewsPin();heat.invalidate();};
  clearPin.onclick=clearNewsFocus;
  heat.root.append(clearPin);
  const emitStudy=(action:string,data:object)=>parent.postMessage({channel:TERMINAL_CHANNEL,action,key:key(),...data},location.origin);
  const pick=(e:PointerEvent)=>{
    if(!picking||store.state.replay)return;
    const box=heat.overlay.getBoundingClientRect(),x=e.clientX-box.left;
    if(e.type==='pointerdown'){
      if(x<0||x>heat.plotW||e.clientY-box.top>heat.plotH)return;
      originX=x;heat.root.setPointerCapture(e.pointerId);
    }else if(originX!==undefined){
      const step=TIMEFRAMES[store.state.timeframe],bar=(v:number)=>Math.floor(heat.view.tOf(v,heat.plotW)/step)*step;
      const from=bar(Math.min(originX,x)),to=Math.min(bar(Math.max(originX,x))+step,Math.floor((hub.currentTick?.at??Date.now())/1000)*1000);
      originX=undefined;picking=false;
      focus=to>from?{from,to,market:store.state.marketId,interval:store.state.timeframe}:undefined;
      emitStudy('picked',{focus});heat.invalidate();
    }else return;
    e.preventDefault();e.stopImmediatePropagation();
  };
  heat.root.addEventListener('pointerdown',pick,true);heat.root.addEventListener('pointerup',pick,true);
  window.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented)return;
    if(newsFocus){clearNewsFocus();e.preventDefault();e.stopImmediatePropagation();return;}
    if(!picking&&!focus)return;
    focus=undefined;picking=false;originX=undefined;heat.invalidate();emitStudy('picked',{clear:true});
  });
  let capture=false, lastBook=0, prints:TerminalTrade[]=[];
  let comparing=false,comparisonIds='',comparison:VenueComparison[]=[],comparisonAt=0;
  function updateComparison(){
    const source=hub.source;if(!(source instanceof BrowserSource))return;
    const ids=comparing&&!store.state.replay?marketIds(store.state):[], set=ids.join('|');
    if(set===comparisonIds)return;
    comparisonIds=set;comparison=[];
    source.setComparison(ids,(returned,groups)=>{
      if(comparing&&returned.join('|')===comparisonIds){comparison=groups;comparisonAt=Date.now();}
    });
  }
  const forward=(batch:Omit<TerminalEvents,'key'>)=>{
    if(capture&&!store.state.replay)parent.postMessage({channel:TERMINAL_CHANNEL,action:'events',batch:{key:key(),...batch}},location.origin);
  };
  const subscribe=()=>{
    const s=store.state, id=s.marketId;
    prints=[];lastBook=0;reader.reset();
    if(hub.source instanceof BrowserSource)hub.source.onAux=forward;
    hub.source.selectPrints?.(s.replay?'':id,items=>{
      if(store.state.replay||id!==store.state.marketId)return;
      const trades=items.filter(x=>x.instrumentId===id).map(x=>({id:x.tradeId,time:x.t,price:x.price,size:x.amount,side:x.side}));
      if(!trades.length)return;
      reader.trades(trades);prints=prints.concat(trades).slice(-500);forward({trades});
    });
  };
  const post=(action:string,frame?:TerminalFrame)=>parent.postMessage({channel:TERMINAL_CHANNEL,action,frame}, location.origin);
  const publish=()=>{
    const s=store.state, m=s.markets.find(v=>(v.instrumentId??v.id)===s.marketId);
    const connected=s.connected && !!m && hub.source.venues.live?.(s.marketId)!==false;
    const sample=roundTrip(connected&&!s.replay&&!document.hidden?m?.venue:undefined),rtt=sample?.ms;
    const tick=connected&&!s.replay?hub.currentTick:null, at=tick?.at??0;
    const same=m && s.marketId===s.seriesInstrument && s.timeframe===s.candlesTimeframe;
    const fresh=!!tick;
    const step=TIMEFRAMES[s.timeframe];
    const ready=same&&fresh&&step&&s.candles.at(-1)?.[0]===Math.floor(at/step)*step;
    const reference=document.getElementById('coink-reference');
    if(reference){
      const fallback=s.candles.length && s.seriesInstrument && s.seriesInstrument!==s.marketId;
      const short=!s.replay&&s.marketId&&(!same||s.candles.length<2||(fresh&&!ready));
      reference.hidden=!fallback&&!short;
      reference.textContent=fallback?(language()==='zh'?'参考 K 线：':'Reference candles: ')+s.seriesInstrument:
        short?historyHint(s.marketId,language()==='zh')||(language()==='zh'?'本所历史 K 线待补':'Awaiting market history'):'';
      reference.title=language()==='zh'?'当前市场的历史数据不齐，参考 K 线不用于本所统计。':'History incomplete. Reference candles are excluded from this market’s statistics.';
    }
    const delay=document.getElementById('coink-delay');
    if(delay){
      const ms=(tick?.received??0)-at;
      const live=fresh&&ms>=0;
      const zh=language()==='zh';
      const raw=connected&&!s.replay&&hub.chartTick?.id===s.marketId?hub.chartTick:null;
      const measured=sample?.offset,lead=raw?.received&&raw.at&&Date.now()-raw.received<12000?raw.at-raw.received:undefined;
      const skew=measured!=null&&Math.abs(measured)>1000?`${zh?'本机时钟偏差':'Local clock offset'} ${-measured} ms`:'';
      delay.textContent=fresh&&rtt!=null?`RTT ${rtt} ms`:live?`${zh?'成交延迟':'Trade lag'} ${Math.round(ms)} ms`:
        s.replay?(zh?'历史回放':'Replay'):!connected?(zh?'当前市场未连接':'Market offline'):fresh&&tick?.received&&ms<0?
        `${zh?'时钟偏差':'Clock skew'} ${Math.round(ms)} ms`:(zh?'等待实时成交':'Awaiting live trades');
      delay.title=(fresh&&rtt!=null?(zh?'本所公开接口往返时间；':'Public API round trip. '):'')+(fresh&&tick?.received?`${zh?'成交时间差':'Trade time difference'} ${Math.round(ms)} ms · `:'')+(zh?'本机接收时间 − 成交时间，受时钟偏差影响':'Local arrival minus exchange time; affected by clock skew');
      if(!fresh&&lead!=null&&lead>0)delay.textContent=skew||`${zh?'成交时间领先':'Trade time ahead'} ${lead} ms`;
      if(skew)delay.title+=` · ${skew}`;
    }
    const rows=ready?s.candles.slice(-500).map(r=>r.slice(0,6) as number[]):[];
    // A chart is a single snapshot. Never repair the host copy with a different price.
    if (rows.length && rows.at(-1)?.[4] !== tick?.price) rows.length=0;
    lastSent=Date.now();
    post('frame',{id:s.marketId,venue:m?.venue??'',base:m?.base??'',quote:m?.quote??'',symbol:m?.symbol??'',kind:m?.marketType??'',
      interval:s.timeframe,instrument:s.seriesInstrument,seriesInterval:s.candlesTimeframe??'',connected,replay:!!s.replay,
      observed:at,received:at?tick?.received:undefined,rtt,rows,zone:s.timeZone,from:heat.view.t0,to:heat.view.t1,heat:heat.heatVisible,footprint:s.show.footprint,obi:obi&&s.show.book,
      trades:ready&&m?.quote==='USDT'?prints.filter(x=>x.time>=at-60_000&&x.time<=at):undefined,
      comparison:comparing&&s.connected&&!s.replay&&lastSent-comparisonAt<12000?comparison:undefined,toolbarHeight:toolbar?.offsetHeight});
  };
  const reset=()=>{
    lines=[];lineKey='';picking=false;originX=undefined;
    const s=store.state;
    if(s.replay||focus?.market!==s.marketId||focus.interval!==s.timeframe)focus=undefined;
    if(newsFocus&&(s.replay||newsFocus.market!==s.marketId||newsFocus.interval!==s.timeframe))clearNewsFocus();
    heat.invalidate();
  };
  const drawings=new DrawingLayer();
  heat.root.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.shiftKey||!drawings.marks.length||picking||drawings.key!==key()||store.state.replay||e.target!==heat.overlay)return;
    const box=heat.overlay.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;
    const hit=drawings.hit(x,y);
    if(hit){e.stopImmediatePropagation();emitStudy('drawing-picked',{run:drawings.run,id:hit.id,x:e.clientX,y:e.clientY});}
  },true);
  heat.coinkLines=(ctx,w,h)=>{
    const s=store.state;
    drawings.hits.length=0;drawings.segments.length=0;
    if(drawings.key===key()&&!s.replay&&s.marketId===s.seriesInstrument&&s.timeframe===s.candlesTimeframe&&drawings.marks.length)drawings.draw(ctx,heat.view,w,h);
    const selections=[focus,newsFocus];
    for(const focus of selections)if(focus&&focus.market===s.marketId&&focus.interval===s.timeframe&&s.seriesInstrument===s.marketId&&s.candlesTimeframe===s.timeframe&&!s.replay){
      const v=heat.view,x=v.xOf(focus.from,w),width=Math.max(4,v.xOf(focus.to,w)-x);
      ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();ctx.fillStyle=ctx.strokeStyle=paletteOf(s.theme).ui;
      if(!focus.overlay?.length){ctx.globalAlpha=.18;ctx.fillRect(x,0,width,h);ctx.globalAlpha=.85;ctx.strokeRect(x,0,width,h);}
      for(const r of projectResearch(focus,w,([at,price])=>({x:v.xOf(at,w),y:v.yOf(price,h)}))){
        ctx.save();ctx.globalAlpha=.95;ctx.lineWidth=1.6;ctx.setLineDash([6,3]);
        if(r.zone){ctx.globalAlpha=.16;ctx.fillRect(r.x1,r.y1,r.x2-r.x1,r.y2-r.y1);ctx.globalAlpha=.95;ctx.strokeRect(r.x1,r.y1,r.x2-r.x1,r.y2-r.y1);}
        else {ctx.beginPath();ctx.moveTo(r.x1,r.y1);ctx.lineTo(r.x2,r.y2);ctx.stroke();}
        ctx.font='600 11px system-ui, sans-serif';ctx.textAlign='left';ctx.textBaseline='alphabetic';
        ctx.fillStyle='#152538';ctx.fillRect(r.labelX-3,r.labelY-12,ctx.measureText(r.label).width+7,15);
        ctx.fillStyle='#d8edff';ctx.fillText(r.label,r.labelX,r.labelY);ctx.restore();
      }
      if(focus.price){const y=v.yOf(focus.price,h);ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
      if(focus.label&&x+width>=0&&x<=w&&w>95){
        const label=focus.label.slice(0,58);ctx.globalAlpha=.96;ctx.font='500 12px system-ui, sans-serif';
        const tw=Math.min(w-12,ctx.measureText(label).width+16,290),left=Math.max(6,Math.min(x+3,w-tw-6));
        ctx.fillStyle='#152538';ctx.fillRect(left,26,tw,22);ctx.fillStyle='#d8edff';ctx.textAlign='left';ctx.textBaseline='middle';
        ctx.fillText(label,left+8,37,tw-16);
      }
      ctx.restore();
    }
    if (!lines.length || lineKey!==key() || s.marketId!==s.seriesInstrument || s.timeframe!==s.candlesTimeframe || s.replay || !hub.currentTick) return;
    const p=paletteOf(s.theme), v=heat.view;
    ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();ctx.lineWidth=1.4;
    for (const line of lines) {
      const x=v.xOf(line.first.time*1000,w), end=v.xOf(line.last.time*1000,w), y=v.yOf(line.first.price,h), last=v.yOf(line.last.price,h);
      ctx.strokeStyle=ctx.fillStyle=line.side==='support'?p.bid:p.ask;
      if (line.kind==='fvg') {ctx.globalAlpha=0.16;ctx.fillRect(x,y,end-x,last-y);ctx.globalAlpha=1;continue;}
      ctx.setLineDash(line.kind==='level'?[6,4]:[]);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(end,last);ctx.stroke();
    }
    ctx.restore();
  };
  let savedDepth:Pick<typeof store.state,'depthSource'|'depthFirst'> & {visible:boolean}|undefined;
  function layers(){const s=store.state;emitStudy('layers',{levels:s.liqLevels.on,history:s.show.depth&&s.depthSource==='liq'})}
  const pendingStudy=new Map<string,AbortController>();
  const receive=(e:MessageEvent)=>{
    if (e.source!==parent || e.origin!==location.origin || e.data?.channel!==TERMINAL_CHANNEL) return;
    const {action,theme,enabled}=e.data;
    if(action==='language'){void switchLanguage(e.data.lang).then(()=>{syncNewsPin();heat.invalidate();}).catch(()=>emitStudy('language-error',{}));return;}
    if(action==='news-focus-clear'){clearNewsFocus();return;}
    if(action==='getLayers'){layers();return;}
    if(action==='history-coverage'){
      const source=hub.source, id=store.state.marketId, scope=key();
      const {from,to,requestId}=e.data;
      if(!(source instanceof BrowserSource)||scope!==e.data.key||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||
        from%60000||to%60000||from>=to||to-from>86400000||typeof requestId!=='string')return;
      void Promise.all([source.coverage([id],'trades',from,to).catch(()=>null),source.coverage([id],'depth',from,to).catch(()=>null)])
        .then(([trades,depth])=>{if(source===hub.source&&scope===key())emitStudy('history-coverage',{requestId,trades,depth});});
      return;
    }
    if(['applyDrawingOverlay','selectDrawing','setLayers','setHistoryWindow','restoreViewport'].includes(action)){
      const s=store.state,ack=(ok:boolean)=>emitStudy('terminal-ack',{requestId:e.data.requestId,operation:action,ok});
      if(e.data.key!==key()||s.replay){ack(false);return;}
      if(action==='applyDrawingOverlay'){
        drawings.key=key();drawings.run=e.data.run;drawings.marks=e.data.marks;drawings.selected='';drawings.hits.length=0;drawings.segments.length=0;
      }else if(action==='selectDrawing'){
        if(drawings.run!==e.data.run||drawings.key!==key()){ack(false);return;}
        drawings.selected=e.data.id;
      }else if(action==='setLayers')store.set({liqLevels:{...s.liqLevels,on:!!enabled}});
      else if(action==='setHistoryWindow'){
        if(enabled&&!(s.show.depth&&s.depthSource==='liq')){savedDepth={visible:s.show.depth,depthSource:s.depthSource,depthFirst:s.depthFirst};store.set({show:{...s.show,depth:true},depthSource:'liq',depthFirst:true});}
        else if(!enabled&&s.show.depth&&s.depthSource==='liq'){store.set({show:{...s.show,depth:savedDepth?.visible??false},depthSource:savedDepth?.depthSource??s.depthSource,depthFirst:savedDepth?.depthFirst??s.depthFirst});savedDepth=undefined;}
      }else{
        const {from,to}=e.data;if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to){ack(false);return;}
        store.set({followLive:false});heat.view.t0=from;heat.view.t1=to;
      }
      heat.invalidate();ack(true);layers();return;
    }
    if(action==='inspect-stop'){pendingStudy.get(e.data.id)?.abort();return;}
    if(action==='inspect'){
      const {challenge:c,key:origin}=e.data;
      if(!c?.id||origin!==key()||pendingStudy.size>=5||store.state.replay)return;
      const ctl=new AbortController();pendingStudy.set(c.id,ctl);
      void reader.query(c,ctl.signal).catch(()=>undefined).then(data=>{
        if(!ctl.signal.aborted&&key()===origin&&!store.state.replay)emitStudy('inspected',{requestId:c.id,data});
      }).finally(()=>pendingStudy.delete(c.id));return;
    }
    if(action==='collect'||action==='pick'||action==='focus'||action==='news-focus'){
      if(e.data.key!==key()||store.state.replay)return;
      if(action==='pick'){picking=!!enabled;originX=undefined;if(picking)revealChart();return;}
      if(action==='focus'||action==='news-focus'){
        const target:StudyFocus|undefined=e.data.focus;
        if(target&&(target.market!==store.state.marketId||target.interval!==store.state.timeframe||!Number.isFinite(target.from)||!Number.isFinite(target.to)||target.to<=target.from||
          target.overlay!==undefined&&(!Array.isArray(target.overlay)||target.overlay.length>6)))return;
        if(action==='news-focus'){newsFocus=target;syncNewsPin();}
        else focus=target;
        if(target)revealChart();
        if(target&&(target.from<heat.view.t0||target.to>heat.view.t1)){
          const span=Math.max(heat.view.t1-heat.view.t0,(target.to-target.from)*2),mid=(target.to+target.from)/2;
          store.set({followLive:false});heat.view.t0=mid-span/2;heat.view.t1=mid+span/2;
        }
        heat.invalidate();return;
      }
      const {requestId,observed,received,range,zone}=e.data;
      void reader.collect(observed,range,lineKey===key()?lines:[],zone,received).then(data=>emitStudy('collected',{requestId,data}),()=>emitStudy('collected',{requestId}));return;
    }
    if (action==='theme') {
      const id=palette(theme); if (id!==store.state.theme) store.set(themeChange(store.state,id,true));
    } else if (action==='capture') {
      capture=!!enabled;subscribe();
    } else if(action==='compare'){
      comparing=!!enabled;updateComparison();
    } else if (action==='obi') {
      obi=!!enabled; setObi(obi);
      if (obi && !store.state.show.book) store.set({show:{...store.state.show,book:true}});
    } else if (action==='heat') {
      heat.heatVisible=!!enabled;
      heat.invalidate();
    } else if(action==='backup'||action==='screenshot') {
      toolbar?.dispatchEvent(new Event('coink:'+action));
    } else if (action==='timeframe') {
      if(!store.state.replay&&Object.hasOwn(TIMEFRAMES,e.data.interval))store.set({timeframe:e.data.interval});
    } else if (action==='lines') {
      if (e.data.key!==key() || store.state.replay) return;
      lines=e.data.lines;lineKey=key();heat.invalidate();return;
    } else if (action==='refresh') void hub.loadSeries(true).catch(()=>undefined);
    else if (action!=='sync') return;
    publish();
  };
  const unsubscribe=store.subscribe((s,c)=>{
    if(c.has('marketId')||c.has('timeframe')||c.has('replay')){drawings.marks=[];drawings.hits=[];savedDepth=undefined;}
    if(c.has('liqLevels')||c.has('show')||c.has('depthSource'))layers();
    if(c.has('levels'))reader.sample();
    if(c.has('markets')||c.has('scope')||c.has('disabledVenues')||c.has('replay'))updateComparison();
    if(c.has('marketId')||c.has('timeframe')||c.has('replay'))subscribe();
    if(capture && c.has('levels') && !s.replay && s.levels && s.levels.asOf-lastBook>=250){
      const b=s.levels.books.find(b=>b.id===s.marketId);
      if(b&&!b.coarse&&b.timestamp!==lastBook){
        const side=(values:typeof b.bids)=>{
          const out:{price:number;size:number}[]=[];
          for(let i=0;i<values.lo.length&&out.length<100;i++){
            const price=values.lo[i];
            if(price===values.hi[i]&&price>0&&values.usd[i]>0)out.push({price,size:values.usd[i]/price});
          }
          return out;
        };
        lastBook=b.timestamp;
        const bids=side(b.bids),asks=side(b.asks);
        if(bids.length&&asks.length)forward({book:{time:lastBook,bids,asks}});
      }
    }
    if (c.has('show') && obi && !s.show.book) {obi=false;setObi(false);}
    if (c.has('marketId') || c.has('timeframe') || c.has('seriesInstrument') || c.has('replay') || c.has('connected')) {reset();publish();}
    else if (c.has('show') || (c.has('candles') && Date.now()-lastSent>=1000)) publish();
  });
  window.addEventListener('message',receive);
  const timer=window.setInterval(()=>{if(!document.hidden && Date.now()-lastSent>=950) publish();},1000);
  window.addEventListener('pagehide',()=>{clearInterval(timer);unsubscribe();setObi(false);window.removeEventListener('message',receive);post('leave');},{once:true});
  post('ready'); publish();
}
