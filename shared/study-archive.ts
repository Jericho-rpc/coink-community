import {z} from 'zod';

// Only aggregates cross the iframe boundary. Timestamps are UTC ms.
const at=z.number().int().positive().max(8.64e15),n=z.number().finite().nonnegative().max(1e24),p=n.positive();
export const hourMs=3600000;
export const levelKinds=['potential','stops','takes'] as const;
export const tapeKinds=['flow','forced','large','oi','depth','funding','profile','accounts','activeAccounts','topAccounts','topPositions','heatmap'] as const;
export const levelsMarket='hyperliquid:BTC-PERP';
export const archiveCredit='Data: liquiditymapper.com';
export const archiveLink='https://liquiditymapper.com/';
// [radius in percentage points, cumulative USD below, cumulative USD above].
const level=z.object({at,known:at,mark:p,bands:z.array(z.tuple([p.max(100),n,n])).min(1).max(8)}).strict();
const levels=z.object({group:z.enum(['all','profitable','losing']),since:at,cut:at,
  state:z.enum(['off','unsupported','excluded','outside','unavailable','partial','ready']),
  potential:z.array(level).max(768),stops:z.array(level).max(768),takes:z.array(level).max(768)}).strict();
// [side 1 USD, side 2 USD, sample count, largest USD, timestamp of largest]
const prints=z.tuple([n,n,z.number().int().positive(),p,at]);
const share=z.tuple([at,z.number().finite().min(0).max(1)]);
const hour=z.object({from:at,to:at,flow:z.tuple([n,n,z.number().int().min(0).max(60)]).optional(),
  forced:prints.optional(),large:prints.optional(),oi:z.tuple([at,p]).optional(),depth:z.tuple([at,p,n,n]).optional(),
  profile:z.tuple([p,p,p,p]).optional(),accounts:share.optional(),activeAccounts:share.optional(),topAccounts:share.optional(),topPositions:share.optional(),
  funding:z.tuple([at,z.number().finite().min(-2).max(2)]).optional()}).strict();
const heat=z.tuple([at,at,p,n,n]);
export const studyArchive=z.object({hosted:z.boolean(),levels,heatmap:z.array(heat).max(128).optional(),markets:z.array(z.object({id:z.string().max(90),hours:z.array(hour).max(25)}).strict()).max(40)}).strict();
export type StudyArchive=z.infer<typeof studyArchive>;
export type ArchiveHour=z.infer<typeof hour>;
export type LevelHistory=z.infer<typeof levels>;
// Salvage individual readings. Never upgrade an incomplete history to ready.
export function repairArchive(s:Parameters<typeof validArchive>[0],raw:unknown):StudyArchive|undefined{
  if(!raw||typeof raw!=='object')return;
  const a=raw as StudyArchive,cut=s.event?s.from:s.observed;
  const empty:LevelHistory={group:'all',cut,since:Math.floor(s.observed/86400000)*86400000-7*86400000,state:'unavailable',potential:[],takes:[],stops:[]};
  const header=levels.safeParse({...a.levels,potential:[],takes:[],stops:[]});
  const out:StudyArchive={hosted:a.hosted===true,markets:[],levels:header.success?header.data:empty,heatmap:[]};
  const ok=(archive:StudyArchive)=>validArchive({...s,archive});
  if(!ok(out))out.levels=empty;
  const list=(v:unknown,n:number):unknown[]=>Array.isArray(v)?v.slice(0,n):[];
  for(const kind of levelKinds)for(const v of list(a.levels?.[kind],768)){
    const r=level.safeParse(v),last=out.levels[kind].at(-1);
    if(r.success&&(!last||r.data.known>last.known)&&ok({...out,levels:{...empty,state:'partial',[kind]:[r.data]}}))out.levels[kind].push(r.data);
    else if(out.levels.state==='ready')out.levels.state='partial';
  }
  if(!ok(out))out.levels=empty;
  for(const v of list(a.heatmap,128)){
    const r=heat.safeParse(v);if(!r.success)continue;
    out.heatmap!.push(r.data);if(!ok(out))out.heatmap!.pop();
  }
  const base={...out,levels:empty,heatmap:[]};
  for(const v of list(a.markets,40)){
    const m=v as StudyArchive['markets'][number];if(typeof m?.id!=='string'||out.markets.some(t=>t.id===m.id))continue;
    const hours:ArchiveHour[]=[];
    for(const rawHour of list(m.hours,25)){
      const h=rawHour as ArchiveHour,row=hour.safeParse({from:h?.from,to:h?.to});if(!row.success||row.data.from<(hours.at(-1)?.to??0))continue;
      for(const key of tapeKinds){
        if(key==='heatmap'||h[key]===undefined)continue;
        const item=hour.safeParse({...row.data,[key]:h[key]});
        if(item.success&&ok({...base,markets:[{id:m.id,hours:[item.data]}]}))Object.assign(row.data,item.data);
      }
      if(Object.keys(row.data).length>2)hours.push(row.data);
    }
    if(hours.length)out.markets.push({id:m.id,hours});
  }
  return ok(out)?out:undefined;
}
export function validArchive(s:{archive?:StudyArchive;market:{id:string};observed:number;event:boolean;from:number;to:number;venues:{market:{id:string;kind:string}}[]}){
  if(!s.archive)return true;
  const {levels:l,markets}=s.archive,cut=s.event?s.from:s.observed,end=Math.floor((s.event?s.to:s.observed)/60000)*60000;
  const ids=new Map(s.venues.map(v=>[v.market.id,v.market.kind]));
  const heat=s.archive.heatmap??[];
  if(heat.some(([a,b,,bid,ask],i)=>!s.archive?.hosted||b<=a||b>cut||a<(i?heat[i-1][1]:0)||b-a>4096*60000||bid+ask<=0))return false;
  if(l.cut!==cut||l.since%86400000||l.since<Math.floor((s.observed-10000)/86400000)*86400000-7*86400000||new Set(markets.map(m=>m.id)).size!==markets.length)return false;
  for(const kind of levelKinds){
    const rows=l[kind];
    if(rows.length&&(!ids.has(levelsMarket)||!s.archive.hosted||!['partial','ready'].includes(l.state)))return false;
    for(const [i,row] of rows.entries()){
      if(row.at<l.since||row.known<row.at||row.known>cut||i&&rows[i-1].known>=row.known)return false;
      if(row.bands.some(([r,b,a],j)=>j>0&&(r<=row.bands[j-1][0]||b<row.bands[j-1][1]||a<row.bands[j-1][2])))return false;
    }
  }
  return markets.every(({id,hours})=>ids.has(id)&&hours.every((h,i)=>{
    if(h.from%60000||h.to%60000||h.from<(i?hours[i-1].to:end-86400000)||h.to>end||h.to<=h.from||h.to-h.from>hourMs)return false;
    if(ids.get(id)==='spot'&&(h.oi||h.funding||h.forced||h.accounts||h.activeAccounts||h.topAccounts||h.topPositions)||h.flow&&h.flow[2]*60000>h.to-h.from)return false;
    if(h.profile&&(id!==s.market.id||h.profile[2]>h.profile[0]||h.profile[1]<h.profile[0])||h.depth&&h.depth[2]+h.depth[3]<=0)return false;
    for(const point of [h.depth,h.oi,h.funding,h.accounts,h.activeAccounts,h.topAccounts,h.topPositions])if(point&&(point[0]<=h.from||point[0]>h.to))return false;
    for(const row of [h.large,h.forced])if(row&&(row[4]<h.from||row[4]>=h.to||row[3]>Math.max(row[0],row[1])))return false;
    return true;
  }));
}
