import {useEffect} from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Grip, LayoutGrid, Plus } from 'lucide-react';
import Grid from 'react-grid-layout/legacy';
import { bottom, calcGridItemPosition, type Layout } from 'react-grid-layout/core';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { getScopedItem, setScopedItem, removeScopedItem } from '../storage';
import {useLanguage,useText} from '../language';
import { columns, fitModules, gap, pitch, readPlan, type ModuleSize, type Plan } from './module-grid';
import './ModuleLayout.css';

const storageKey='coink:modules:1',slotKey=storageKey+':selected';
const slotId=(n:number)=>n===1?storageKey:`${storageKey}:preset:${n}`;
const countKey=storageKey+':count';
function slotNumber(key:string){try{const n=Number(getScopedItem(key));return Number.isInteger(n)&&n>0&&n<=100?n:1}catch{return 1}}
function workspaceCount(){
  const prior=[3,2].find(n=>['',':compact',':global'].some(suffix=>saved(slotId(n)+suffix)));
  return Math.max(prior??1,slotNumber(slotKey),slotNumber(countKey));
}
function saved(key=storageKey){try{return readPlan(getScopedItem(key))}catch{return}}
type Tile=ModuleSize & {node:HTMLElement;name:string};
type Board={tiles:Tile[];width:number;height:number;root:HTMLElement;doc:Document;available:boolean};
const deckWidth:Record<string,number>={market:256,time:153,heat:206,panels:300,chart:440,alerts:174,tools:78};
function collect(root:HTMLElement,doc:Document,en:boolean):Board {
  const tiles:Tile[]=[];
  const label=(zh:string,english:string)=>en?english:zh;
  for(const node of doc.querySelectorAll<HTMLElement>('.toolbar.cockpit>[data-deck]')){
    const key=node.dataset.deck!;
    if(node.classList.contains('ck-trigger')){
      const minWidth=key==='market'?235:key==='heat'?130:key==='time'?100:en?95:78;
      tiles.push({id:'deck-'+key,name:node.querySelector('span')?.textContent||key,node,deck:true,minWidth,minHeight:32});
      continue;
    }
    const englishExtra:Record<string,number>={market:36,panels:170,chart:212,alerts:42};
    tiles.push({id:'deck-'+key,name:node.querySelector('legend')?.textContent||key,node,deck:true,minWidth:(deckWidth[key]||200)+(en?englishExtra[key]??0:0),minHeight:78});
  }
  for(const node of doc.querySelectorAll<HTMLElement>('main [data-module]:not([hidden])')){
    const id=node.dataset.module!,chart=id==='heat',side=id==='book'||id==='cvd';
    const name=chart?label('主图','Chart'):id==='book'?label('订单簿','Order book'):id==='cvd'?label('资金流','Order flow'):node.querySelector('.pane-head strong')?.textContent||id;
    tiles.push({id,name,node,minWidth:chart?420:side?250:340,minHeight:chart?260:side?260:110});
  }
  const add=(id:string,selector:string,name:string,minWidth:number,minHeight:number)=>{
    const node=root.querySelector<HTMLElement>(selector);
    if(node&&!node.hidden)tiles.push({id,node,name,minWidth,minHeight});
  };
  add('stats','.terminal-host>.terminal-stats',label('量能与波动','Volume & volatility'),280,60);
  add('wire','.terminal-host>.terminal-wire',label('市场资讯','Market news'),320,340);
  add('assistant',':scope>.assistant-panel',label('图表分析','Chart analysis'),330,360);
  add('studies',':scope>.added-studies',label('多图与指标','Multi-chart'),420,320);
  add('compare','.terminal-host>.venue-comparison',label('跨所对比','Compare venues'),540,260);
  // The venue selector, two toolbars and footprint legend need their own room.
  add('metals','.terminal-host>.metals-tools',label('金银与外汇','Metals & FX'),420,524);
  add('tools','.terminal-host>.order-tools',label('订单流工具','Order flow tools'),420,300);
  return {tiles,root,doc,width:root.clientWidth,height:root.clientHeight,
    available:root.clientWidth>=760&&tiles.some(t=>t.deck)&&tiles.some(t=>t.id==='heat')&&!doc.querySelector('.toolbar.collapsed')};
}
function observeBoard(host:HTMLElement,en:boolean,update:(b:Board|undefined)=>void){
  const root=host.parentElement!;
  let frame:number|undefined,previous:Board|undefined;
  const schedule=()=>{frame??=requestAnimationFrame(read)};
  const mutations=new MutationObserver(schedule),resize=new ResizeObserver(schedule);
  function read(){
    frame=undefined;mutations.disconnect();
    mutations.observe(root,{childList:true,attributes:true,attributeFilter:['class']});
    mutations.observe(host,{childList:true});
    for(const n of host.querySelectorAll(':scope>.flow-tools'))mutations.observe(n,{attributes:true,attributeFilter:['hidden']});
    const map=host.querySelector<HTMLIFrameElement>(':scope>.coink-order-flow-workspace>iframe');
    const doc=map?.contentDocument;
    if(!doc||!root.classList.contains('terminal-workspace')){previous=undefined;update(undefined);return}
    for(const n of doc.querySelectorAll('#app,main,.chart-col,.flow-col,.side-col,.toolbar,[data-module]')){
      mutations.observe(n,{childList:!n.hasAttribute('data-module'),attributes:true,attributeFilter:['hidden','class']});
    }
    const b=collect(root,doc,en);
    if(previous&&previous.width===b.width&&previous.height===b.height&&previous.available===b.available&&previous.doc===doc&&previous.tiles.length===b.tiles.length&&b.tiles.every((tile,i)=>tile.node===previous!.tiles[i].node))return;
    previous=b;update(b);
  }
  resize.observe(root);host.addEventListener('load',schedule,true);read();
  return ()=>{mutations.disconnect();resize.disconnect();host.removeEventListener('load',schedule,true);if(frame!==undefined)cancelAnimationFrame(frame)};
}

// Keep the exchange worker, charts and their pointer handlers mounted. The edit
// layer uses the same grid as the order-flow terminal; only geometry crosses frames.
export function ModuleLayout(){
  const t=useText(),lang=useLanguage(),anchor=useRef<HTMLSpanElement>(null);
  const [preset,setPreset]=useState(()=>slotNumber(slotKey));
  const [count,setCount]=useState(workspaceCount);
  const addMenu=useRef<HTMLDetailsElement>(null);
  const spaces=document.getElementById('coink-workspaces');
  const id=slotId(preset),compactKey=id+':compact',globalKey=id+':global';
  const [board,setBoard]=useState<Board>(),[plan,apply]=useState<Plan|undefined>(()=>saved(id)),[editing,edit]=useState(false);
  const [error,fail]=useState(false);
  const compact=useRef<Plan|undefined>(undefined),overlay=useRef<Plan|undefined>(undefined);
  const slot=document.getElementById('coink-modules');
  const active=board?.available&&!!plan;
  useEffect(()=>{
    const menu=addMenu.current;if(!menu)return;
    const close=()=>{menu.open=false};
    const outside=(e:Event)=>{if(!menu.contains(e.target as Node))close()};
    const escape=(e:KeyboardEvent)=>{if(menu.open&&e.key==='Escape'){close();menu.querySelector('summary')?.focus()}};
    document.addEventListener('pointerdown',outside);document.addEventListener('focusin',outside);
    window.addEventListener('blur',close);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);
      window.removeEventListener('blur',close);document.removeEventListener('keydown',escape)};
  },[spaces,board?.available,editing,count]);
  useLayoutEffect(()=>observeBoard(anchor.current!.parentElement!,lang==='en',setBoard),[lang]);
  useLayoutEffect(()=>{
    if(!board||!active)return;
    const {root,doc}=board;
    root.dataset.modular='';doc.body.dataset.coinkGrid='';
    const notify=()=>doc.defaultView?.dispatchEvent(new Event('coink-layout'));
    notify();
    return ()=>{delete root.dataset.modular;delete doc.body.dataset.coinkGrid;notify()};
  },[board?.root,board?.doc,active]);
  const layout=board&&active?fitModules(board.tiles,board.width,board.height,plan):[];
  const height=Math.max((board?.height??0)-56,bottom(layout)*pitch);
  useLayoutEffect(()=>{
    if(!active||!board||!plan)return;
    const {tiles,root,width}=board;
    root.style.setProperty('--board-height',height+56+'px');
    for(const tile of tiles){
      const item=layout.find(i=>i.i===tile.id)!;
      const pos=calcGridItemPosition({cols:columns,containerWidth:width,rowHeight:pitch-gap,margin:[gap,gap],containerPadding:[0,0],maxRows:Infinity},item.x,item.y,item.w,item.h);
      const el=tile.node;el.dataset.tile=tile.id;
      const z=plan.stack.indexOf(tile.id)+2;
      for(const [key,value] of Object.entries({x:pos.left,y:pos.top,w:pos.width,h:pos.height}))el.style.setProperty('--tile-'+key,value+'px');
      el.style.setProperty('--tile-z',String(z));
    }
    return ()=>{for(const {node} of tiles){delete node.dataset.tile;for(const prop of ['x','y','w','h','z'])node.style.removeProperty('--tile-'+prop)}root.style.removeProperty('--board-height')};
  },[active,board,plan,height]);
  function merge(next:Layout){
    return [...next.map(({i,x,y,w,h})=>({i,x,y,w,h})),...(plan?.items??[]).filter(p=>!next.some(n=>n.i===p.i))];
  }
  function finish(reset=false){
    // Saving without a manual edit should keep adapting to new modules, screen
    // sizes and languages. Only drag/resize commits explicit coordinates.
    const next=reset?undefined:plan;
    if(!next||next.mode==='compact')compact.current=next;
    if(!next||next.mode==='global')overlay.current=next;
    try{
      if(next)setScopedItem(id,JSON.stringify(next));else removeScopedItem(id);
      if(compact.current)setScopedItem(compactKey,JSON.stringify(compact.current));else removeScopedItem(compactKey);
      if(overlay.current)setScopedItem(globalKey,JSON.stringify(overlay.current));else removeScopedItem(globalKey);
      setScopedItem(slotKey,String(preset));fail(false);
    }catch{fail(true)}
    apply(next);edit(false);board?.root.scrollTo(0,0);
  }
  function start(){
    board?.root.scrollTo(0,0);
    compact.current=saved(compactKey);overlay.current=saved(globalKey);
    apply(plan??{mode:'compact',items:[],stack:[]});edit(true);
  }
  const global=plan?.mode==='global';
  useEffect(()=>{
    if(!active||!editing)return;
    const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){apply(saved(id));edit(false)}};
    window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);
  },[active,editing,id]);
  function switchSlot(value:number){
    if(editing||value===preset)return;
    setPreset(value);apply(saved(slotId(value)));board?.root.scrollTo(0,0);
    try{setScopedItem(slotKey,String(value));fail(false)}catch{fail(true)}
  }
  function addWorkspace(copy:boolean){
    if(editing)return;
    if(addMenu.current)addMenu.current.open=false;
    const n=workspaceCount()+1;
    if(n>100){setCount(100);return}
    try{
      for(const suffix of ['',':compact',':global']){
        const source=copy?(suffix?saved(id+suffix):plan):undefined;
        const key=slotId(n)+suffix;
        if(source)setScopedItem(key,JSON.stringify(source));else removeScopedItem(key);
      }
      setScopedItem(countKey,String(n));setCount(n);switchSlot(n);
    }catch{fail(true)}
  }
  return <><span hidden ref={anchor}/>
    {spaces&&board?.available&&createPortal(<>
      <select aria-label={t('切换工作区','Switch workspace')} disabled={editing} value={preset} onChange={e=>switchSlot(Number(e.target.value))}>
        {Array.from({length:count},(_,i)=><option key={i} value={i+1}>{i===0?t('默认工作区','Default workspace'):`${t('工作区','Workspace')} ${i+1}`}</option>)}
      </select>
      {!editing&&count<100&&<details ref={addMenu} name="terminal-tools">
        <summary title={t('新建工作区','New workspace')} aria-label={t('新建工作区','New workspace')}><Plus size={17}/></summary>
        <div><button onClick={()=>addWorkspace(false)}><Plus size={15}/>{t('空白工作区','Blank workspace')}</button>
        <button onClick={()=>addWorkspace(true)}><Copy size={15}/>{t('复制当前工作区','Duplicate workspace')}</button></div>
      </details>}
      {error&&<span role="alert">{t('工作区未保存','Workspace not saved')}</span>}
    </>,spaces)}
    {slot&&board?.available&&createPortal(<>
      {!editing?<button title={t('调整模块位置与大小','Move and resize modules')} onClick={start}><LayoutGrid size={13}/>{global?t('全局式','Free'):plan?t('紧凑式','Compact'):t('模块布局','Layout')}</button>:<>
        <button aria-pressed={!global} onClick={()=>{if(global){overlay.current=plan;apply(compact.current??{mode:'compact',items:[],stack:[]})}}}>{t('紧凑式','Compact')}</button>
        <button aria-pressed={global} onClick={()=>{if(!global){compact.current=plan;apply(overlay.current??{...plan!,items:merge(layout),mode:'global'})}}}>{t('全局式','Free')}</button>
        <button onClick={()=>finish(true)}>{t('恢复默认','Reset')}</button>
        <button onClick={()=>{apply(saved(id));edit(false)}}>{t('取消','Cancel')}</button>
        <button className="module-apply" onClick={()=>finish()}>{t('完成','Done')}</button>
      </>}
      {error&&<span role="alert">{t('布局未保存','Layout not saved')}</span>}
    </>,slot)}
    {active&&editing&&board&&plan&&<div className="module-editor" style={{height}}>
      <div className="grid-actions"><span>{t('拖动排列 · 拉角缩放','Drag to move · Resize at corners')}</span><button onClick={()=>{apply(saved(id));edit(false)}}>{t('取消','Cancel')}</button><button onClick={()=>finish()}>{t('保存布局','Save layout')}</button></div>
      <Grid width={board.width} layout={layout} cols={columns} rowHeight={pitch-gap} margin={[gap,gap]} containerPadding={[0,0]}
        allowOverlap={global} compactType={global?null:'vertical'} resizeHandles={['se','sw']} useCSSTransforms={false}
        onDragStop={next=>apply(prev=>({...prev!,items:merge(next)}))} onResizeStop={next=>apply(prev=>({...prev!,items:merge(next)}))}>
        {board.tiles.map(tile=><div key={tile.id} className="module-handle" style={{zIndex:plan.stack.indexOf(tile.id)+2}}
          onPointerDown={()=>{if(global)apply(p=>({...p!,stack:[...p!.stack.filter(i=>i!==tile.id),tile.id]}))}}>
          <span><Grip size={16}/>{tile.name}</span></div>)}
      </Grid>
    </div>}
  </>;
}
