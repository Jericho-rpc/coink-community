import {useMemo,type ReactNode} from 'react';
import {Crosshair,ExternalLink,ScanLine} from 'lucide-react';
import type {Fact,StudyPresentation} from '../../shared/market-study';
import {storyPath} from '../../shared/wire';
import {useText} from '../language';
import Markdown from './Markdown';
import {StudyValue} from './StudyValue';
import './StudyDocument.css';

type Props=StudyPresentation & {busy?:boolean;inspect?:(f:Fact)=>void;reportId?:string};

// Chat and saved reports render the same document. Only the navigation target
// differs: live chart / evidence panel, or a frozen row in the archived report.
export function StudyDocument({blocks,facts,zone,busy,inspect,reportId}:Props){
  const t=useText();
  const lookup=useMemo(()=>new Map(facts.map(f=>[f.id,f])),[facts]);
  const clock=useMemo(()=>new Intl.DateTimeFormat('en-GB',{timeZone:zone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}),[zone]);
  const origin=(f:Fact)=>f.members?f.label:f.market;
  const title=(f:Fact)=>`${origin(f)} · ${f.label} · ${f.value} · ${clock.format(f.from)} ${zone}`;
  const action=(f:Fact,content:ReactNode,kind:string)=>reportId?
    <a className={kind} key={f.id} title={title(f)} href={`#report-${reportId}-${f.id}`}>{content}</a>:
    <button type="button" className={kind} key={f.id} disabled={busy||!inspect} title={title(f)} onClick={()=>inspect?.(f)}>{content}</button>;
  const badge=(f:Fact)=>f.coverage==='partial'?<span className="sd-partial">{t('部分','Partial')}</span>:null;
  const ref=(f:Fact)=>action(f,<>{!reportId&&<Crosshair size={11}/>}{f.id} <span>{f.label}</span>{badge(f)}</>,'sd-ref');
  const when=(f:Fact)=>{
    const parts=Object.fromEntries(clock.formatToParts(f.from).map(v=>[v.type,v.value]));
    return <time dateTime={new Date(f.from).toISOString()} title={zone}>{parts.month}-{parts.day}<br/>{parts.hour}:{parts.minute}:{parts.second}</time>;
  };
  return <div className="study-document">
    {blocks.map((b,i)=>{
      const rows=b.refs.map(id=>lookup.get(id)).filter((f):f is Fact=>!!f);
      return <div key={i} className="sd-block">
        {b.text&&<div className="markdown sd-prose"><Markdown sourceLinksOnly highlights={b.highlights}>{b.text}</Markdown></div>}
        {rows.length>0&&(b.type==='text'?<div className="sd-links">{rows.map(ref)}</div>:
          b.type==='metrics'?<div className="sd-metrics">{rows.map(f=>action(f,<>
            <span>{f.label} {badge(f)}</span><strong><StudyValue fact={f}/></strong>
            <small>{f.members?`${f.members.length} ${t('个市场','markets')}`:origin(f)} · {f.id}</small>
          </>,'sd-measure'))}</div>:
          b.type==='table'?<div className="sd-table" role="region" aria-label={t('数据对照表','Data comparison')} tabIndex={0}>
            <table><thead><tr><th>{t('指标 / 市场','Field / Market')}</th><th>{t('观测值','Reading')}</th><th>{t('依据','Source')}</th></tr></thead>
            <tbody>{rows.map(f=><tr key={f.id}><td>{f.label}{!f.members&&<small>{origin(f)}</small>}</td><td><StudyValue fact={f}/> {badge(f)}</td><td>{action(f,f.id,'sd-cell')}</td></tr>)}</tbody></table>
          </div>:b.type==='chart'?<div className="sd-targets">{rows.map(f=>action(f,<><ScanLine size={15}/><span>{f.label} · {f.id}<small><StudyValue fact={f}/> {badge(f)}</small></span></>,'sd-target'))}</div>:
          <ol className={'sd-timeline'+(b.type==='news'?' sd-news':'')}>{rows.map(f=><li key={f.id} data-tone={f.tone}>
            {when(f)}<div>{action(f,<>{f.label} {badge(f)}<small><StudyValue fact={f}/></small></>,'sd-event')}
            <div className="sd-origin">{f.id}{!f.story&&` · ${origin(f)}`} {f.story&&<a href={storyPath(f.story)} target="_blank" rel="noopener noreferrer">{t('查看报道','Read story')} <ExternalLink size={11}/></a>}</div></div>
          </li>)}</ol>)}
        {b.unresolved&&<small className="sd-note">{t(`未找到 ${b.unresolved} 个引用来源`,`${b.unresolved} unavailable references`)}</small>}
        {b.compareFlow&&<small className="sd-note">{t('请对照原始成交方向','Check the cited trade direction')}</small>}
      </div>;
    })}
  </div>;
}
