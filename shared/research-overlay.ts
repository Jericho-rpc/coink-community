import type {ResearchLine,StudyFocus} from './market-study.ts';

type ScreenPoint={x:number;y:number};
type Point=ResearchLine['first'];
const validPoint=(p:Point)=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>0);

// Project only evidence anchors. The result is ephemeral: neither renderer inserts
// it into the editable chart, its undo stack, or the automatic drawing layer.
export function projectResearch(focus:StudyFocus|undefined,width:number,project:(p:Point)=>ScreenPoint|null){
  if(!Array.isArray(focus?.overlay)||width<=0)return [];
  return focus.overlay.slice(0,6).flatMap(line=>{
    if(!line||!['trend','level','zone'].includes(line.kind)||!validPoint(line.first)||!validPoint(line.last)||typeof line.label!=='string')return [];
    const a=project(line.first),b=project(line.last);
    if(!a||!b||![a.x,b.x,a.y,b.y].every(Number.isFinite))return [];
    const level=line.kind==='level',zone=line.kind==='zone';
    const x1=level?0:zone?Math.min(a.x,b.x):a.x;
    const x2=level?width:zone?Math.max(a.x,b.x,x1+6):b.x;
    const y1=zone?Math.min(a.y,b.y):a.y,y2=zone?Math.max(a.y,b.y,y1+2):level?y1:b.y;
    if(Math.max(x1,x2)<0||Math.min(x1,x2)>width)return [];
    return [{x1,x2,y1,y2,zone,label:line.label.slice(0,24),labelX:Math.max(6,Math.min(width-96,level?width-104:x1+4)),labelY:Math.max(15,y1-6)}];
  });
}
