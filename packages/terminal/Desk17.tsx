import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown, ChevronsDown, Maximize2, Minimize2, Minus, X } from 'lucide-react';
import { getScopedItem, setScopedItem } from '../../src/storage';
import { useText } from '../../src/language';
import type { NewsWindowSummary } from '@coink/news/Feeds17';
import './mobile-workspace.css';
import './news-window.css';
export type Route = 'chart' | 'news' | 'data' | 'ai';
export const routes = ['chart', 'data', 'news', 'ai'] as const;
export function pathRoute(): Route {
  const q = new URLSearchParams(location.search);
  return (
    routes.find((r) => location.pathname.replace(/\/$/, '') === '/' + r) ??
    (q.get('open') === 'data-market'
      ? 'data'
      : q.get('open') === 'research'
        ? 'ai'
        : q.get('view') === 'news'
          ? 'news'
          : 'chart')
  );
}
function savedWindows(guest: boolean) {
  try {
    const ids = JSON.parse(getScopedItem('coink:desk17:open') || '[]');
    return routes
      .filter(
        (id) =>
          id !== 'chart' &&
          (!guest || id === 'news') &&
          id !== pathRoute() &&
          Array.isArray(ids) &&
          ids.includes(id),
      )
      .sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
  } catch {
    return [];
  }
}
export function useDesk(
  guest: boolean,
  workspace: () => void,
  login: (name: 'research' | 'data-market') => void,
) {
  const [route, set] = useState(pathRoute),
    [floating, open] = useState<Route[]>(() => savedWindows(guest)),
    [seen, visit] = useState<Route[]>([route, ...floating]),
    [mobile, setMobile] = useState(innerWidth <= 768);
  const top = (r: Route) =>
    open((s) => (!s.includes(r) || s.at(-1) === r ? s : [...s.filter((x) => x !== r), r]));
  useEffect(() => {
    try {
      setScopedItem('coink:desk17:open', JSON.stringify(floating));
    } catch {}
  }, [floating]);
  useEffect(() => {
    const onResize = () => setMobile(innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const navigate = (r: Route, overlay = false, push = true) => {
    if (guest && (r === 'ai' || r === 'data')) {
      login(r === 'ai' ? 'research' : 'data-market');
      return;
    }
    workspace();
    const float = overlay && r !== 'chart' && (r === 'ai' || innerWidth > 768),
      next = float ? 'chart' : r;
    if (push && location.pathname !== '/' + next) history.pushState(null, '', '/' + next);
    set(next);
    visit((s) => (s.includes(r) ? s : [...s, r]));
    if (r !== 'chart') {
      if (float) window.dispatchEvent(new CustomEvent('coink:restore-window', { detail: r }));
      open((s) => [...s.filter((x) => x !== r), ...(float ? [r] : [])]);
    }
  };
  useEffect(() => {
    const back = () => navigate(pathRoute(), false, false);
    const onOpen = (e: Event) => navigate((e as CustomEvent<Route>).detail, true);
    window.addEventListener('popstate', back);
    window.addEventListener('coink:float', onOpen);
    if (guest && ['ai', 'data'].includes(route)) back();
    else if (location.pathname === '/' && !location.search) history.replaceState(null, '', '/chart');
    else if (
      location.pathname === '/' &&
      ['research', 'data-market'].includes(new URLSearchParams(location.search).get('open') || '')
    )
      history.replaceState(null, '', '/' + route);
    return () => {
      window.removeEventListener('popstate', back);
      window.removeEventListener('coink:float', onOpen);
    };
  }, []);
  return {
    route,
    seen,
    floating,
    top,
    navigate,
    active: (r: Route) => route === r || (route === 'chart' && (!mobile || r === 'ai') && floating.includes(r)),
    close: (r: Route) => {
      open((s) => s.filter((x) => x !== r));
      if (route === r) navigate('chart');
    },
  };
}
type Desk = ReturnType<typeof useDesk>;
export function DeskLink({
  id,
  desk,
  label,
  children,
}: {
  id: Route;
  desk: Desk;
  label: string;
  children?: ReactNode;
}) {
  const t = useText(),
    ref = useRef<HTMLDetailsElement>(null);
  return (
    <div className="d17-link" data-current={desk.route === id}>
      <a
        href={'/' + id}
        aria-label={label}
        aria-current={desk.route === id ? 'page' : undefined}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          desk.navigate(id);
        }}
      >
        <span className="fullName3">{label}</span>
        <span className="compactName3">
          {{ chart: t('看盘', 'Chart'), data: t('数据', 'Data'), news: t('资讯', 'News'), ai: 'AI' }[id]}
        </span>
      </a>
      <details name="desk17" ref={ref}>
        <summary aria-label={label + ' ' + t('菜单', 'menu')}>
          <ChevronDown size={14} />
        </summary>
        <div
          className="d17-pop"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('button,a') && ref.current) ref.current.open = false;
          }}
        >
          <button onClick={() => desk.navigate(id)}>{label}</button>
          {id !== 'chart' ? (
            <button className={id !== 'ai' ? 'd17-wide' : ''} onClick={() => desk.navigate(id, true)}>
              {t('在看盘中浮动显示', 'Float on chart')}
            </button>
          ) : (
            <>
              <button onClick={() => window.dispatchEvent(new Event('coink:reset-floats'))}>
                {t('重置浮窗位置', 'Reset windows')}
              </button>
            </>
          )}
          {children}
        </div>
      </details>
    </div>
  );
}
function geometry(id: Route) {
  const key = 'coink:desk17:' + id;
  const d = {
    x: id === 'data' ? 18 : id === 'news' ? 100 : innerWidth - 516,
    y: id === 'data' ? 36 : id === 'news' ? 75 : 52,
    w: id === 'ai' ? 492 : 570,
    h: Math.min(710, innerHeight - 160),
  };
  return { key, d };
}
function usableHeight() {
  return document.querySelector<HTMLElement>('.d17-stack')?.clientHeight || innerHeight - 52;
}
function flag(key: string) {
  try {
    return getScopedItem(key) === '1';
  } catch {
    return false;
  }
}
function fit(p: ReturnType<typeof geometry>['d']) {
  const height = usableHeight();
  const w = Math.max(335, Math.min(innerWidth, p.w)),
    h = Math.min(height, Math.max(165, p.h));
  return {
    w,
    h,
    x: Math.min(innerWidth - w, Math.max(0, p.x)),
    y: Math.min(height - h, Math.max(0, p.y)),
  };
}
export function Surface({
  id,
  desk,
  label,
  children,
  summary,
}: {
  id: Route;
  desk: Desk;
  label: string;
  children: ReactNode | ((minimized: boolean) => ReactNode);
  summary?: NewsWindowSummary;
}) {
  const news = id === 'news';
  const t = useText(),
    { key, d } = geometry(id),
    [rect, move] = useState<typeof d>(() => {
      try {
        const saved = JSON.parse(getScopedItem(key) || 'null');
        if (saved && [saved.x, saved.y, saved.w, saved.h].every(Number.isFinite))
          return news || innerWidth <= 768 ? saved : fit(saved);
      } catch {}
      return innerWidth <= 768 ? d : fit(d);
    }),
    [max, zoom] = useState(() => !news && flag(key + ':max')),
    [min, fold] = useState(() => desk.floating.includes(id) && flag(key + ':min')),
    drag = useRef<{ pointer: number; x: number; y: number; size: boolean; p: typeof rect } | undefined>(
      undefined,
    );
  const full = desk.route === id,
    visible = desk.active(id);
  useEffect(() => {
    const reset = () => {
        move(fit(geometry(id).d));
        zoom(false);
        fold(false);
      },
      resize = () => {
        if (!news && innerWidth > 768) move((r) => fit(r));
      };
    const stack = document.querySelector('.d17-stack');
    const observer = new ResizeObserver(resize);
    if (stack) observer.observe(stack);
    window.addEventListener('resize', resize);
    window.addEventListener('coink:reset-floats', reset);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('coink:reset-floats', reset);
    };
  }, [id, news]);
  useEffect(() => {
    const restore = (e: Event) => {
      if ((e as CustomEvent).detail === id) fold(false);
    };
    window.addEventListener('coink:restore-window', restore);
    return () => window.removeEventListener('coink:restore-window', restore);
  }, [id]);
  useEffect(() => {
    const save = () => {
      try {
        if (innerWidth > 768) setScopedItem(key, JSON.stringify(rect));
        setScopedItem(key + ':max', max ? '1' : '0');
        setScopedItem(key + ':min', min ? '1' : '0');
      } catch {}
    };
    const timer = setTimeout(save, 120);
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', save);
    };
  }, [key, rect, max, min]);
  function start(e: React.PointerEvent, size = false) {
    if (
      e.button !== 0 ||
      drag.current ||
      (size && min) ||
      (e.target as HTMLElement).closest('button') ||
      (max && !min) ||
      innerWidth <= 768 ||
      full
    )
      return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, size, x: e.clientX, y: e.clientY, p: rect };
  }
  return (
    <section
      className={'d17-pane d17-' + id + (full ? ' full' : min ? ' minimized' : max ? ' maximized' : '')}
      hidden={!visible}
      aria-label={label}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        zIndex: 60 + desk.floating.indexOf(id),
      }}
      onPointerDownCapture={() => desk.top(id)}
      onFocusCapture={() => desk.top(id)}
      onPointerMove={(e) => {
        const a = drag.current;
        if (!a || a.pointer !== e.pointerId) return;
        const dx = e.clientX - a.x,
          dy = e.clientY - a.y,
          p = a.p,
          x = p.x + dx,
          y = p.y + dy;
        if (news) {
          move(a.size
            ? { ...p, w: Math.max(335, Math.min(innerWidth, p.w + dx)), h: Math.max(165, Math.min(usableHeight(), p.h + dy)) }
            : { ...p, x, y });
          return;
        }
        move(
          fit(
            a.size
              ? { ...p, w: Math.min(innerWidth - p.x, p.w + dx), h: Math.min(usableHeight() - p.y, p.h + dy) }
              : {
                  ...p,
                  x: x < 14 ? 0 : x + p.w > innerWidth - 14 ? innerWidth - p.w : x,
                  y: y < 14 ? 0 : y + p.h > usableHeight() - 14 ? usableHeight() - p.h : y,
                },
          ),
        );
      }}
      onLostPointerCapture={(e) => {
        if (drag.current?.pointer === e.pointerId) drag.current = undefined;
      }}
    >
      <header onPointerDown={(e) => start(e)}>
        <strong>{news && min && !full ? summary?.label ?? label : label}</strong>
        {news && min && !full && (
          <span className="d17-news-summary" title={summary?.text || undefined}>{summary?.text || t('等待本频道更新…', 'Waiting for an update…')}</span>
        )}
        {full ? (
          <button className={id === 'ai' ? '' : 'd17-wide'} onClick={() => desk.navigate(id, true)}>
            {t('浮窗看盘', 'Float on chart')}
          </button>
        ) : news ? (
          <>
            <button type="button" title={min ? t('还原浮窗', 'Restore window') : t('最小化为一行摘要', 'Minimize to one line')} onClick={() => fold(!min)}>
              {min ? <ChevronsDown size={16} /> : <Minus size={15} />}
            </button>
            <button type="button" title={t('最大化到独立页面', 'Maximize to full page')} onClick={() => desk.navigate(id)}>
              <Maximize2 size={15} />
            </button>
          </>
        ) : (
          <>
            <button title={min ? t('还原', 'Restore') : t('最小化', 'Minimize')} onClick={() => fold(!min)}>
              {min ? <Maximize2 size={15} /> : <Minus size={15} />}
            </button>
            <button
              title={t('切换大小', 'Resize')}
              onClick={() => {
                zoom(!max);
                fold(false);
              }}
            >
              {max ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
            <button title={t('独立页面', 'Full page')} onClick={() => desk.navigate(id)}>
              <ArrowUpRight size={16} />
            </button>
          </>
        )}
        <button
          title={t('关闭', 'Close')}
          onClick={() => {
            desk.close(id);
            document.querySelector<HTMLElement>(`.d17-link>a[href="/${id}"]`)?.focus();
          }}
        >
          <X size={16} />
        </button>
      </header>
      <div className="d17-body">{typeof children === 'function' ? children(min && !full) : children}</div>
      {!full && !max && <span className="grip" onPointerDown={(e) => start(e, true)} />}
    </section>
  );
}
