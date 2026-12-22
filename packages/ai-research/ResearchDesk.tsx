import { MoreHorizontal } from 'lucide-react';
import {api,send} from '../../src/api';
import { motion, useReducedMotion } from 'motion/react';
import { lazy, Suspense } from 'react';
import { Thinking, Steps, Pending } from '../../src/ui/Loading';
const Streaming = lazy(() => import('../../src/ui/terminal/Streaming'));
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  Newspaper,
  ChartCandlestick,
  Bookmark,
  Settings2,
  ChevronDown,
  Clock3,
  MessageSquare,
  PanelLeft,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { getScopedItem, setScopedItem } from '../../src/storage';
import { useText } from '../../src/language';
import type { Item } from '../../src/api';
import type { StudyTrace } from '../../src/components/StudyStream';

import { outputIssue } from '../../shared/research-output';
import { useResearchHistory } from './useResearchHistory';
import './history.css';

export function ResearchStart({ onDraft, market }: { onDraft?: (question: string) => void; market: string }) {
  const t = useText();
  if (!onDraft)
    return (
      <div className="rd-start">
        <span className="rd-logo" aria-hidden="true" />
        <h1>{t('今天想研究什么？', 'What would you like to explore?')}</h1>
      </div>
    );
  const topics = [
    {
      Icon: ChartNoAxesCombined,
      title: t('行情异动', 'Price moves'),
      question: t(
        '分析 ' + market + ' 最近一小时的涨跌，结合成交量和持仓量解释可能的原因。',
        'Explain the last hour of price action in ' + market + ' using volume and open interest.',
      ),
    },
    {
      Icon: ChartCandlestick,
      title: t('关键价位', 'Key levels'),
      question: t(
        '结合当前图表，找出 ' + market + ' 的关键支撑和阻力，并说明依据。',
        'Identify key support and resistance for ' + market + ' and explain the chart evidence.',
      ),
    },
    {
      Icon: Newspaper,
      title: t('新闻影响', 'News impact'),
      question: t(
        '过去 24 小时有哪些新闻可能影响 ' + market + '？请按时间对照行情。',
        'Which news events may have affected ' +
          market +
          ' in the last 24 hours? Compare their timing with the chart.',
      ),
    },
  ];
  return (
    <div className="rd-prompts">
      {topics.map(({ Icon, title, question }) => (
        <button type="button" key={title} onClick={() => onDraft(question)} title={question}>
          <Icon size={16} />
          {title}
          <ArrowUpRight size={13} />
        </button>
      ))}
    </div>
  );
}

const bookmarkKey = 'coink:research-favorites-171';
function favorites(): string[] {
  try {
    const ids: unknown = JSON.parse(getScopedItem(bookmarkKey) || '[]');
    return Array.isArray(ids) ? ids.filter((i) => typeof i === 'string') : [];
  } catch {
    return [];
  }
}
export function ResearchDesk({
  sessions,
  current,
  onSelect,
  onNew,
  onAll,
  onSettings,
  host,
}: {
  sessions: Item[];
  current: Item | null;
  onSelect: (s: Item) => void;
  onNew: () => void;
  onAll: () => void;
  onSettings?: () => void;
  host: Ref<HTMLDivElement>;
}) {
  const t = useText(),
    [saved, save] = useState(favorites),
    [archive,archiveOnly]=useState(false),[menu,toggleMenu]=useState(''),[error,fail]=useState(''),
    [only, filter] = useState(false),
    [query, search] = useState(''),
    [searching, openSearch] = useState(false),
    [collapsed, collapse] = useState(false),
    [drawer, show] = useState(false);
  const root = useRef<HTMLDivElement>(null),
    toggle = useRef<HTMLButtonElement>(null),
    side = useRef<HTMLElement>(null);
  const compact = () => (root.current?.clientWidth ?? 0) <= 780;
  const history = useResearchHistory(query, sessions);
  const records = history.result?.items;
  const oldTerm = history.result?.term;
  useEffect(() => { toggleMenu(''); fail(''); }, [query, only, archive]);
  const favorite=(s:Item)=>s.favorite??saved.includes(s.id);
  const group=(s:Item)=>{const now=new Date(),dt=new Date(s.updatedAt*1000);const diff=(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())-Date.UTC(dt.getFullYear(),dt.getMonth(),dt.getDate()))/86400000;return s.pinnedAt?t('置顶','Pinned'):diff<1?t('今天','Today'):diff===1?t('昨天','Yesterday'):diff<7?t('过去七天','Past week'):t('更早','Earlier')};
  const visible=(records??sessions).filter(s=>archive?!!s.archived:!s.archived&&(!only||favorite(s)));
  async function manage(s:Item,action:string){toggleMenu('');fail('');const path='/sessions/'+s.id;try{
   if(action==='export'){const item=await api(path);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(item,null,2)],{type:'application/json'}));a.download='CoinK-'+s.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);return}
   const expectedRevision=s.metadataRevision??0;
   if(action==='delete'){if(!confirm(t('永久删除这段研究和消息？','Permanently delete this conversation?')))return;await send(path,{expectedRevision,expectedUpdatedAt:s.updatedAt,expectedMessageCount:s.messageCount},'DELETE');if(current?.id===s.id)onNew()}
   else{const value=action==='title'?prompt(t('研究主题','Title'),s.title)?.trim():action==='pinned'?!s.pinnedAt:action==='favorite'?!favorite(s):!s.archived;if(value==null||value==='')return;
     const updated=await send(path,{expectedRevision,[action]:value},'PATCH');
     if(updated?.id===s.id && records && !history.busy && !history.failed && !query.trim() && action!=='pinned') { history.update(updated); return; }
   }
   if(action==='delete') history.remove(s.id);
   history.refresh();
  }catch(e){fail(String(e))}}
  useEffect(()=>{
    if(!menu) return;
    const trigger=side.current?.querySelector<HTMLButtonElement>('.rd-row button[aria-expanded=true]');
    const outside=(e:PointerEvent)=>{if(e.target instanceof Element&&!e.target.closest('.rd-actions,.rd-row button[aria-expanded]'))toggleMenu('')};
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.repeat&&!document.querySelector('[aria-modal=true],dialog:modal')){e.stopImmediatePropagation();toggleMenu('');trigger?.focus({preventScroll:true})}};
    document.addEventListener('pointerdown',outside);window.addEventListener('keydown',close,true);
    return ()=>{document.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',close,true)};
  },[menu]);
  function dismiss() {
    show(false);
    toggle.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (drawer) side.current?.querySelector('button')?.focus();
  }, [drawer]);
  useEffect(() => {
    if (!drawer) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !side.current?.querySelector('.rd-actions') && !document.querySelector('[aria-modal=true],dialog:modal') && !(e.target instanceof HTMLInputElement)) {
        e.stopPropagation();
        dismiss();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [drawer]);
  return (
    <div ref={root} className={'d17-chat rd' + (collapsed ? ' rd-fold' : '') + (drawer ? ' rd-drawer' : '')}>
      <button
        type="button"
        ref={toggle}
        className="rd-toggle"
        aria-label={t('展开研究记录', 'Show research history')}
        onClick={() => (compact() ? show(true) : collapse(false))}
      >
        <PanelLeft size={17} />
      </button>
      {drawer && (
        <button className="rd-shade" aria-label={t('关闭记录列表', 'Dismiss history')} onClick={dismiss} />
      )}
      <aside ref={side} aria-label={t('研究记录', 'Research history')}>
        <div className="rd-sidehead">
          <strong>{t('研究记录', 'Research history')}</strong>
          <button
            aria-label={t('搜索会话', 'Search sessions')}
            aria-expanded={searching}
            onClick={() => {
              search('');
              openSearch(!searching);
            }}
          >
            <Search size={16} />
          </button>
          <button
            aria-label={t('收起侧栏', 'Collapse sidebar')}
            onClick={() => {
              if (compact()) dismiss();
              else {
                collapse(true);
                show(false);
              }
            }}
          >
            {drawer ? <X size={17} /> : <PanelLeft size={17} />}
          </button>
        </div>
        {searching && (
          <input
            autoFocus
            type="search"
            maxLength={200}
            aria-label={t('搜索会话', 'Search sessions')}
            placeholder={t('搜索标题或币种', 'Search title or asset')}
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                search('');
                openSearch(false);
                e.stopPropagation();
              }
            }}
          />
        )}
        <button
          className="rd-new"
          onClick={() => {
            filter(false); archiveOnly(false);
            search('');
            show(false);
            onNew();
          }}
        >
          <Plus size={17} />
          {t('新建对话', 'New chat')}
        </button>
        <div className="rd-tabs">
          <button aria-pressed={!only&&!archive} onClick={() => {filter(false);archiveOnly(false)}}>
            {t('最近', 'Recent')}
          </button>
          <button aria-pressed={only&&!archive} onClick={() => {filter(true);archiveOnly(false)}}>
            {t('已收藏', 'Saved')}
          </button>
          <button aria-pressed={archive} onClick={()=>archiveOnly(true)}>{t('归档','Archive')}</button>
        </div>
        <div className="rd-list" onKeyDown={e=>{if(e.key==='Escape'&&menu){e.stopPropagation();toggleMenu('')}}}>
          {error&&<small role="alert">{error}</small>}
          {(history.stale || history.failed) && <div className="rd-history-note" role="status">
            {history.failed && <span>{t('记录读取失败','Could not load history')}</span>}
            {(records || sessions.length > 0) && <span>{oldTerm ? t(`仍显示「${oldTerm}」的结果`, `Showing results for “${oldTerm}”`) : t('仍显示上次的全部记录列表','Showing the previous unfiltered list')}</span>}
            {history.failed && <button type="button" onClick={history.retry}>{t('重新读取','Retry')}</button>}
          </div>}
          {visible.map((s,i)=>{const title=s.title?.replace(/^[^·]+ · [^·]+ · (?:CoinK AI|市场研究) · /i,'')||s.symbol;return <div key={s.id} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))toggleMenu('')}}>
            {(!i||group(s)!==group(visible[i-1]))&&<small className="rd-day">{group(s)}</small>}
            <div className="rd-row" data-current={current?.id===s.id}><button title={title} onClick={()=>{show(false);onSelect(s)}}><span>{title}<em>{s.preview?.replace(/[#*]/g,'')||s.symbol}</em></span></button><button aria-expanded={menu===s.id} aria-label={t('管理对话','Manage chat')} onClick={()=>toggleMenu(menu===s.id?'':s.id)}><MoreHorizontal size={16}/></button></div>
            {menu===s.id&&<div className="rd-actions">{Object.entries({title:t('重命名','Rename'),pinned:s.pinnedAt?t('取消置顶','Unpin'):t('置顶','Pin'),favorite:favorite(s)?t('取消收藏','Unsave'):t('收藏','Save'),archived:s.archived?t('恢复','Restore'):t('归档','Archive'),export:t('导出','Export'),delete:t('删除','Delete')}).map(([action,label])=><button key={action} onClick={()=>void manage(s,action)}>{label}</button>)}</div>}
          </div>})}
          {history.busy ? <div className="wire-loading" role="status" aria-label={t('正在读取研究记录','Loading history')}/> : !history.failed && !history.stale && !visible.length && (
            <small>
              {history.more ? t('已加载记录中暂无匹配','No matches in loaded pages') : query
                ? t('未找到相关会话', 'No matching chats')
                : only
                  ? t('暂无收藏', 'No saved chats')
                  : archive?t('暂无归档','No archived chats'):t('暂无研究记录', 'No research yet')}
            </small>
          )}
          {history.more && !history.failed && !history.busy && <button type="button" className="rd-more" onClick={history.next}>
            {t('加载更多','Load more')} · {history.result?.page}/{history.result?.pages}
          </button>}
        </div>
        <button
          className="rd-all"
          onClick={() => {
            show(false);
            onAll();
          }}
        >
          <Clock3 size={16} />
          {t('全部记录', 'All sessions')}
          <ArrowUpRight size={14} />
        </button>
        <button
          className="rd-all"
          disabled={!onSettings}
          onClick={() => {
            show(false);
            onSettings?.();
          }}
        >
          <Settings2 size={16} />
          {t('模型设置', 'Model settings')}
          <ArrowUpRight size={14} />
        </button>
      </aside>
      <div className="terminal-workspace d17-host" ref={host} />
    </div>
  );
}

const noop = () => () => {},
  empty = () => undefined;
export function LiveResearch({ stage, trace, model }: { stage: string; trace?: StudyTrace; model: string }) {
  const t = useText(),
    snapshot = useSyncExternalStore(trace?.subscribe ?? noop, trace?.read ?? empty),
    raw = snapshot?.lead?.answer || '';
  const steps = trace?.tools ?? [],
    reduced = useReducedMotion(),
    [expanded, setExpanded] = useState(true);
  const answer = raw && !outputIssue(raw) ? raw.replace(/\[e\d+\]/gi, '').replace(/\[e\d*$/i, '') : '';
  useEffect(() => { if(!answer) setExpanded(true); else if (!window.getSelection()?.toString() && !document.activeElement?.closest('.rd-steps')) setExpanded(false); }, [!!answer]);
  const label = answer ? t('正在撰写回答', 'Writing answer') : stage || t('正在准备研究', 'Preparing research');
  return (
    <article className="chat-message assistant rd-stream">
      <div className="message-label">
        <span className="assistant-avatar small" />
        CoinK AI <small>{model}</small>
      </div>
      {!answer && <div><Thinking /></div>}
      <button className="rd-progress" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span role="status">
          {steps.length ? t('调查过程', 'Investigation') + ' · ' + steps.length + ' · ' : ''}
          {label}
        </span>
        <ChevronDown size={15} />
      </button>
      {expanded&&snapshot?.lead?.summary&&<p>{snapshot.lead.summary}</p>}
      {expanded && steps.length > 0 && (
        <ol className="rd-steps">
          {steps.map((s, i) => (
            <motion.li key={i} initial={reduced ? false : { opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }}>
              <span>{s.state === 'ok' ? '✓' : s.state === 'pending' ? '·' : '!'}</span>
              <details><summary>{s.label} · {s.source} {s.reused?t('复用','Reused'):''}</summary><small>{s.at&&new Date(s.at).toLocaleTimeString()}</small><pre>{s.params}</pre><pre>{s.result}</pre></details>
              <time>{s.state === 'pending' ? <Pending /> : s.ms + ' ms'}</time>
            </motion.li>
          ))}
          <li>
            <Steps label={label} total={steps.length} done={steps.filter((x) => x.state !== 'pending').length} />
          </li>
        </ol>
      )}
      {answer && (
        <div className="rd-preview">
          <small>{t('草稿 · 正在核对来源', 'Draft · Checking sources')}</small>
          <Suspense fallback={<div className="markdown sd-prose">{answer}</div>}>
            <Streaming text={answer} />
          </Suspense>
        </div>
      )}
    </article>
  );
}
