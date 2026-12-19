import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, PencilLine, Search } from 'lucide-react';
import { api, send } from '../api';
import { useText } from '../language';
import { articlePath, citation, referenceKey, storyPath, type NewsArticle, type Story, type EventDetail, type WireResult } from '../../shared/wire';

type Library={items:Pick<NewsArticle,'title'|'id'|'updated'>[];siteKey?:string};
type Turnstile={render:(root:HTMLElement,opts:Record<string,unknown>)=>string;remove:(id:string)=>void};
export function Challenge({siteKey,onPass,action='article'}:{siteKey:string;action?:string;onPass:(token:string)=>void}){
  const box=useRef<HTMLDivElement>(null),latest=useRef(onPass),t=useText();latest.current=onPass;
  const [error,fail]=useState(false);
  useEffect(()=>{
    const widget=()=> (window as Window & {turnstile?:Turnstile}).turnstile;
    let id:string|undefined;
    const ready=()=>{
      if(!box.current||!widget())return;
      id=widget()!.render(box.current,{sitekey:siteKey,action,size:'flexible',callback:(token:string)=>latest.current(token),'error-callback':()=>fail(true)});
    };
    const script=document.createElement('script');
    if(widget())ready();else{
      script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.onload=ready;script.onerror=()=>fail(true);document.head.append(script);
    }
    return ()=>{if(id)widget()?.remove(id);script.onload=script.onerror=null;script.remove()};
  },[siteKey]);
  return <><div ref={box}/>{error&&<span role="alert">{t('验证加载失败，请刷新','Unable to load verification. Refresh to retry.')}</span>}</>;
}
function Composer({close}:{close:()=>void}){
  const t=useText(),field=useRef<HTMLTextAreaElement>(null);
  const [title,setTitle]=useState(''),[text,setText]=useState(''),[query,setQuery]=useState('');
  const [items,list]=useState<Pick<Story,'key'|'title'>[]>([]),[error,fail]=useState(''),[busy,wait]=useState(false);
  const request=useRef<AbortController|null>(null);
  async function find(q:string){
    request.current?.abort();const ctrl=request.current=new AbortController(), options={signal:ctrl.signal};
    fail('');list([]);
    try{
      const key=referenceKey(q,location.origin);
      if(key)list([(await api<WireResult<EventDetail>>('/news/events/'+key,options)).data]);
      else if(q.length>80||/^https?:/i.test(q))fail(t('不支持的链接或关键词过长','Unsupported link or search too long'));
      else list((await api<WireResult<Story[]>>(q?'/news/admin/search?q='+encodeURIComponent(q):'/news',options)).data);
    }catch{if(!ctrl.signal.aborted)fail(t('未获取到快讯','Could not load news'))}
  }
  useEffect(()=>{void find('');return()=>request.current?.abort()},[]);
  function insert(key:string){
    const area=field.current!; const ref=`[[${key}]]`, at=area.selectionStart;
    setText(text.slice(0,at)+ref+text.slice(area.selectionEnd));
    requestAnimationFrame(()=>{area.focus();area.setSelectionRange(at+ref.length,at+ref.length)});
  }
  async function publish(){
    wait(true);fail('');
    try{const result=await send('/news/admin/articles',{title,text});location.assign(articlePath(result.id))}
    catch{fail(t('未发布，请核对引用与正文后重试','Not published. Check the references and try again.'));wait(false)}
  }
  return <div className="wire-editor"><div>
    <input placeholder={t('文章标题','Article title')} maxLength={180} value={title} onChange={e=>setTitle(e.target.value)}/>
    <textarea ref={field} value={text} onChange={e=>setText(e.target.value)} maxLength={40000} placeholder={t('正文','Article body')}/>
    <div><button disabled={busy} onClick={close}>{t('取消','Cancel')}</button> <button disabled={busy||!title.trim()||!text.trim()} onClick={()=>void publish()}>{busy?'…':t('发布文章','Publish article')}</button></div>
    {error&&<p role="alert">{error}</p>}</div>
    <aside><b>{t('插入快讯 · 最多 10 条','Insert news · up to 10')}</b>
      <form onSubmit={e=>{e.preventDefault();void find(query.trim())}}><input value={query} onChange={e=>setQuery(e.target.value)} placeholder={t('关键词或事件链接','Keyword or event URL')}/><button aria-label={t('查找','Search')}><Search size={14}/></button></form>
      <button onClick={()=>{setQuery('');void find('')}}>{t('最新快讯','Latest updates')}</button>
      {items.map(r=><button className="wire-update" key={r.key} onClick={()=>insert(r.key)}>{r.title}</button>)}</aside>
  </div>;
}
function Reader({id,siteKey,back}:{id:string;siteKey?:string;back:()=>void}){
  const [article,set]=useState<NewsArticle>(),[error,fail]=useState(false),[retry,reset]=useState(0);
  const t=useText(),pending=useRef<AbortController|null>(null);
  async function load(token?:string){
    pending.current?.abort();const request=pending.current=new AbortController();
    try {set(await api('/news/articles/'+encodeURIComponent(id)+'/read',{method:'POST',body:JSON.stringify({token}),signal:request.signal}))}
    catch{if(!request.signal.aborted)fail(true)}
  }
  useEffect(()=>{if(!siteKey)void load();return ()=>pending.current?.abort()},[siteKey,retry]);
  const parts=[];let offset=0;
  if(article){
    for(const m of article.text.matchAll(citation)){
      const key=`${m[1]}-${m[2]}`,ref=article.references.find(r=>r.key===key);
      parts.push(article.text.slice(offset,m.index),<a key={m.index} href={storyPath(key)}>{ref?.title||key}</a>);offset=m.index!+m[0].length;
    }
    parts.push(article.text.slice(offset));
  }
  return <article className="wire-story"><button onClick={back}><ArrowLeft size={14}/>{t('文章','Articles')}</button>
    {error?<button onClick={()=>{fail(false);reset(r=>r+1)}}>{t('暂不可用，重试','Unavailable · Retry')}</button>:article?<><h1>{article.title}</h1><p>{parts}</p></>:siteKey?<Challenge siteKey={siteKey} onPass={load}/>:'…'}
  </article>;
}
export function ArticleDesk({admin,version}:{admin:boolean;version:number}){
  const t=useText(),[writing,write]=useState(false),[lib,fill]=useState<Library>(),[error,fail]=useState(false);
  const [id,set]=useState(new URLSearchParams(location.search).get('article'));
  useEffect(()=>{
    const c=new AbortController();fail(false);
    void api<Library>('/news/articles',{signal:c.signal}).then(fill).catch(()=>{if(!c.signal.aborted)fail(true)});
    return ()=>c.abort();
  },[version]);
  if(writing)return <Composer close={()=>write(false)}/>;
  return <div className={'wire-body'+(id?' picked':'')}><div className="wire-list">
    {admin&&<button className="wire-new" onClick={()=>write(true)}><PencilLine size={14}/>{t('写文章','New article')}</button>}
    {lib?.items.map(item=><a key={item.id} href={articlePath(item.id)} className="wire-update">{item.title}</a>)}
    {lib&&!lib.items.length&&<div className="wire-status">{t('暂无文章','No articles yet')}</div>}
    </div>{error?<div role="alert">{t('文章列表未更新','Articles unavailable')}</div>:id&&lib?<Reader key={id} id={id} siteKey={lib.siteKey} back={()=>{set(null);history.replaceState(null,'','/?view=news')}}/>:null}
  </div>;
}
