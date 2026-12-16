import {bottom, verticalCompactor, type Layout, type LayoutItem} from 'react-grid-layout/core';

export const columns=120, pitch=8, gap=4;
export type GridMode='compact'|'global';
export type ModuleSize={id:string;minWidth:number;minHeight:number;deck?:boolean};
export type Plan={mode:GridMode;items:Layout;stack:string[]};
export function readPlan(value:string|null):Plan|undefined {
  if(!value)return;
  try{
    const p=JSON.parse(value);
    if(!['compact','global'].includes(p.mode)||!Array.isArray(p.items)||!Array.isArray(p.stack)||p.items.length>80)return;
    if(!p.items.every((a:LayoutItem)=>typeof a.i==='string'&&[a.x,a.y,a.w,a.h].every(v=>Number.isInteger(v)&&v>=0&&v<=4000)))return;
    return {mode:p.mode,items:p.items,stack:p.stack.filter((v:unknown)=>typeof v==='string').slice(-80)};
  }catch{return;}
}

/** Every item uses the same grid, including the chart frame's native DOM panels.
 * Keep desired desktop sizes separate from the temporary fit at a narrower width. */
export function fitModules(modules:ModuleSize[],width:number,height:number,plan?:Plan):Layout {
  const units=(px:number)=>Math.min(columns,Math.ceil((px+gap)*columns/width));
  const rows=(px:number)=>Math.ceil((px+gap)/pitch);
  const defaults:LayoutItem[]=[];
  const add=(m:ModuleSize,x:number,y:number,w:number,h:number)=>{
    defaults.push({i:m.id,x,y,w,h,minW:units(m.minWidth),minH:rows(m.minHeight)});
  };
  let top=0;
  // Balance whole decks across the fewest lines. Greedy wrapping could leave
  // the two backup/screenshot buttons stretched across a row of their own.
  const decks=modules.filter(m=>m.deck);
  const breaks=[{lines:0,waste:0,from:0}];
  for(let end=1;end<=decks.length;end++){
    let used=0,best={lines:Infinity,waste:Infinity,from:0};
    for(let from=end-1;from>=0;from--){
      used+=units(decks[from].minWidth);
      if(used>columns)break;
      const lines=breaks[from].lines+1,waste=breaks[from].waste+(columns-used)**2;
      if(lines<best.lines||lines===best.lines&&waste<best.waste)best={lines,waste,from};
    }
    breaks.push(best);
  }
  const bands:ModuleSize[][]=[];
  for(let end=decks.length;end>0;end=breaks[end].from)bands.unshift(decks.slice(breaks[end].from,end));
  for(const band of bands){
    const total=band.reduce((sum,m)=>sum+units(m.minWidth),0), h=Math.max(...band.map(m=>rows(m.minHeight)));
    let x=0,used=0;
    for(const mod of band){
      used+=units(mod.minWidth);
      const right=Math.round(used*columns/total);
      add(mod,x,top,right-x,h);x=right;
    }
    top+=h;
  }
  const stats=modules.find(m=>m.id==='stats');
  if(stats){add(stats,0,top,columns,rows(stats.minHeight));top+=rows(stats.minHeight)}
  const chart=modules.find(m=>m.id==='heat');
  const sideOrder=['cvd','book','wire','assistant'];
  const sides=modules.filter(m=>sideOrder.includes(m.id)).sort((a,b)=>sideOrder.indexOf(a.id)-sideOrder.indexOf(b.id));
  const strips=modules.filter(m=>!m.deck&&m!==stats&&m!==chart&&!sides.includes(m));
  const mainHeight=Math.max(rows(360),Math.floor((height-56)/pitch)-top);
  let l=0,r=columns;
  for(const m of sides){
    const w=Math.max(units(m.minWidth),m.id==='wire'||m.id==='assistant'?28:22);
    if(r-l-w<units(440)){strips.push(m);continue}
    if(m.id==='cvd'){add(m,l,top,w,mainHeight);l+=w}
    else{r-=w;add(m,r,top,w,mainHeight)}
  }
  // A panel below both sidebars occupies its own row, not part of the plot column.
  const mainBottom=top+mainHeight;
  const wide=(m:ModuleSize)=>units(m.minWidth)>r-l||sides.includes(m)||['studies','tools','compare','metals'].includes(m.id);
  const inline=strips.filter(m=>!wide(m)),full=strips.filter(wide);
  if(chart){
    const h=Math.max(rows(chart.minHeight),mainHeight-inline.reduce((n,m)=>n+rows(m.minHeight),0));
    add(chart,l,top,r-l,h);top+=h;
  }
  for(const m of inline){
    const h=rows(m.minHeight);
    add(m,l,top,r-l,h);top+=h;
  }
  top=Math.max(top,mainBottom);
  for(const m of full){
    const h=rows(m.minHeight);
    add(m,0,top,columns,h);top+=h;
  }
  const base=verticalCompactor.compact(defaults,columns);
  if(!plan?.items.length)return base;
  // A saved full-width row of native decks used 11 units. Compact that row in
  // memory only; preserve manually stacked, resized and overlapping layouts.
  const oldDecks=plan.items.filter(p=>p.i.startsWith('deck-'));
  const slim=decks.length===7&&decks.every(d=>d.minHeight===32)&&oldDecks.length===7&&
    oldDecks.every(p=>p.y===0&&p.h===11)&&plan.items.every(p=>p.i.startsWith('deck-')||p.y>=11);
  const saved=slim?plan.items.map(p=>p.i.startsWith('deck-')?{...p,h:rows(32)}:{...p,y:p.y-11+rows(32)}):plan.items;
  let end=bottom(saved.filter(old=>modules.some(m=>m.id===old.i)));
  const items=base.map(m=>{
    const old=saved.find(p=>p.i===m.i);
    if(!old){const y=end;end+=m.minH!;return {...m,y,h:m.minH!}}
    const w=Math.min(columns,Math.max(m.minW!,old.w));
    return {...m,x:Math.min(columns-w,old.x),y:old.y,w,h:Math.max(m.minH!,old.h)};
  });
  if(plan.mode==='global')return items;
  const fitted=verticalCompactor.compact(items,columns);
  // An unusually narrow window must not push the chart several screens below its toolbar.
  const plot=fitted.find(m=>m.i==='heat'),standard=base.find(m=>m.i==='heat');
  return plot&&standard&&plot.y>standard.y+Math.max(32,rows(height/2))&&bottom(fitted)>bottom(base)+32 ? base : fitted;
}
