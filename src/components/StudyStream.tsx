import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {analystRoles,roleNames,type AnalystRole} from '../../shared/desk-review';
import {studyTextLimit,type StudyDelta} from '../../shared/market-study';
import {useText} from '../language';
import Markdown from './Markdown';
import {outputIssue} from '../../shared/research-output';

type Part={thinking:string;summary:string;answer:string};
type Snapshot=Partial<Record<AnalystRole,Part>>;

// Memory only. In particular these live previews are never ChatMessage fields:
// history, follow-ups, exports, later reviewers and saved reports see checked text only.
export class StudyTrace {
  private value:Snapshot={};
  private listeners=new Set<()=>void>();
  private frame=0;
  expanded=false;
  session?:string;
  read=()=>this.value;
  subscribe=(listen:()=>void)=>{this.listeners.add(listen);return ()=>{this.listeners.delete(listen);};};
  append({role,channel,text}:StudyDelta){
    const part=this.value[role]??{thinking:'',summary:'',answer:''};
    if(channel==='discard'){
      this.value={...this.value,[role]:{...part,answer:''}};
    }else{
      if(part[channel].length+text.length>(channel==='answer'?studyTextLimit:512_000))throw Error('研究流超出长度限制');
      this.value={...this.value,[role]:{...part,[channel]:part[channel]+text}};
    }
    if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;for(const fn of this.listeners)fn();});
  }
  finish(session:string){
    this.session=session;
    for(const role of analystRoles){const part=this.value[role];if(part)this.value={...this.value,[role]:{...part,answer:''}};}
  }
}

function RoleText({role,part,live,preview}:{role:AnalystRole;part:Part;live:boolean;preview:boolean}){
  const t=useText();
  const box=useRef<HTMLDivElement>(null),follow=useRef(true);
  useLayoutEffect(()=>{follow.current=true;if(box.current)box.current.scrollTop=0;},[role]);
  useLayoutEffect(()=>{const el=box.current;if(live&&el&&follow.current&&el.clientHeight)el.scrollTop=el.scrollHeight;},[part,live]);
  return <div ref={box} className="study-stream-text" tabIndex={0} onScroll={e=>{
    const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<32;
  }}>{part.thinking}{part.summary&&<div>{part.summary}</div>}
    {preview&&part.answer&&<p><small>{t('草稿 · 待核对','Draft · Checking evidence')}</small>{part.answer}</p>}
  </div>;
}

// Preserve the author's words, including the last incomplete sentence of a live answer.
// Compact replies often contain no paragraph breaks. Split only at sentence boundaries.
export function StudyAnswer({text}:{text:string}){
  const blocks:string[]=[];
  for(const paragraph of text.split(/\n+/)){
    let block='';
    for(const sentence of paragraph.split(/(?<=[。！？])|(?<=[.!?])(?=\s+[A-Z])/u)){
      if(block&&(block.length>=115||blocks.length===0||/^(?:最强反证|数据缺口|后续观察|反证|局限|但需注意|消息方面|新闻方面|Counterevidence|Limitations)/i.test(sentence.trimStart()))){
        blocks.push(block);block='';
      }
      block+=sentence;
    }
    if(block.trim())blocks.push(block);
  }
  return <div className="study-answer">{blocks.map((body,i)=><p key={i}>{body}</p>)}</div>;
}

export function StudyStream({trace,live=false,onFollow}:{trace:StudyTrace;live?:boolean;onFollow?:()=>void}){
  const t=useText(),value=useSyncExternalStore(trace.subscribe,trace.read);
  const [expanded,setExpanded]=useState(trace.expanded);
  const [pinned,pin]=useState<AnalystRole>();
  const returnToLive=useRef(false);
  // Re-anchor the conversation once the newly selected text has its final size.
  // A reader browsing older roles or scrolling up should never be pulled down.
  useLayoutEffect(()=>{
    if(returnToLive.current){returnToLive.current=false;onFollow?.();}
  },[pinned,onFollow]);
  const roles=analystRoles.filter(role=>value[role]?.thinking||value[role]?.summary||live&&role!=='lead'&&value[role]?.answer);
  const answer=live&&value.lead?.answer;
  if(!answer&&!roles.length)return null;
  const count=roles.reduce((n,r)=>n+(value[r]!.thinking.length+value[r]!.summary.length),0);
  const latest=roles.at(-1);
  const selected=pinned&&roles.includes(pinned)?pinned:latest;
  const name=(role:AnalystRole)=>t(roleNames[role][0],roleNames[role][1]);
  const title=roles.some(r=>value[r]?.thinking)?t('思考过程','Thinking'):roles.some(r=>value[r]?.summary)?t('思考摘要','Reasoning summary'):t('研究进度','Research progress');
  return <div className={'study-stream'+(live?' is-live':'')}>
    {roles.length>0&&<details open={expanded}>
      <summary onClick={e=>{e.preventDefault();trace.expanded=!expanded;setExpanded(!expanded);pin(undefined);}}><span>{title}</span><small>{live?t('接收中','Live'):t('本次会话','This session')}{count>0?` · ${count.toLocaleString()} ${t('字符','chars')}`:''}</small></summary>
      {expanded&&selected&&<div className="study-stream-role">
        {roles.length>1&&<div className="study-stream-picker">
          <select aria-label={t('查看研究角色','View researcher')} value={selected} onChange={e=>{
            const next=roles.find(role=>role===e.target.value);
            returnToLive.current=live&&next===latest;pin(next===latest?undefined:next);
          }}>{roles.map(role=><option key={role} value={role}>{name(role)}</option>)}</select>
          {live&&selected!==latest&&<button type="button" onClick={()=>{
            returnToLive.current=true;pin(undefined);
          }}>{t('跟随当前','Follow live')}</button>}
        </div>}
        <RoleText role={selected} part={value[selected]!} live={live&&selected===latest} preview={live&&selected!=='lead'}/>
      </div>}
    </details>}
    {!!answer&&!outputIssue(answer)&&<div className="study-preview"><small>{t('草稿 · 待核验','Draft · Unverified')}</small><div className="markdown sd-prose"><Markdown sourceLinksOnly>{answer}</Markdown></div></div>}
  </div>;
}
