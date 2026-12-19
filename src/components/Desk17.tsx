import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown, Maximize2, Minimize2, Minus, X } from 'lucide-react';
import { getScopedItem, setScopedItem } from '../storage';
import { useText } from '../language';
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
export function useDesk(guest: boolean, workspace: () => void, login: (name: 'research' | 'data-market') => void) {
  const [route, set] = useState(pathRoute),
    [floating, open] = useState<Route[]>([]),
    [seen, visit] = useState<Route[]>([route]),
    [front, top] = useState<Route>('ai');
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
      top(r);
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
    front,
    top,
    navigate,
    active: (r: Route) => route === r || (route === 'chart' && floating.includes(r)),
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
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          desk.navigate(id);
        }}
      >
        {label}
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
          <button onClick={() => desk.navigate(id)}>{label} ↗</button>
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
function fit(p: ReturnType<typeof geometry>['d']) {
  const w = Math.max(335, Math.min(innerWidth, p.w)),
    h = Math.max(165, Math.min(innerHeight - 60, p.h));
  return {
    w,
    h,
    x: Math.min(innerWidth - w, Math.max(0, p.x)),
    y: Math.min(innerHeight - 58 - h, Math.max(0, p.y)),
  };
}
export function Surface({
  id,
  desk,
  label,
  children,
}: {
  id: Route;
  desk: Desk;
  label: string;
  children: ReactNode;
}) {
  const t = useText(),
    { key, d } = geometry(id),
    [rect, move] = useState<typeof d>(() => {
      try {
        const saved = JSON.parse(getScopedItem(key) || 'null');
        if (saved && [saved.x, saved.y, saved.w, saved.h].every(Number.isFinite))
          return innerWidth <= 768 ? saved : fit(saved);
      } catch {}
      return innerWidth <= 768 ? d : fit(d);
    }),
    [max, zoom] = useState(false),
    [min, fold] = useState(false),
    drag = useRef<{ x: number; y: number; size: boolean; p: typeof rect } | undefined>(undefined);
  const full = desk.route === id,
    visible = desk.active(id);
  useEffect(() => {
    const reset = () => {
        move(fit(geometry(id).d));
        zoom(false);
        fold(false);
      },
      resize = () => {
        if (innerWidth > 768) move((r) => fit(r));
      };
    window.addEventListener('resize', resize);
    window.addEventListener('coink:reset-floats', reset);
    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('coink:reset-floats', reset);
    };
  }, [id]);
  useEffect(() => {
    if (visible) fold(false);
  }, [visible, full]);
  useEffect(() => {
    try {
      if (innerWidth > 768) setScopedItem(key, JSON.stringify(rect));
    } catch {}
  }, [key, rect]);
  function start(e: React.PointerEvent, size = false) {
    if ((e.target as HTMLElement).closest('button') || max || innerWidth <= 768 || full) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { size, x: e.clientX, y: e.clientY, p: rect };
  }
  return (
    <section
      className={
        'd17-pane d17-' + id + (full ? ' full' : max ? ' maximized' : '') + (!full && min ? ' minimized' : '')
      }
      hidden={!visible}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: desk.front === id ? 61 : 60 }}
      onPointerDown={() => desk.top(id)}
      onPointerMove={(e) => {
        const a = drag.current;
        if (!a) return;
        const dx = e.clientX - a.x,
          dy = e.clientY - a.y,
          p = a.p,
          x = p.x + dx,
          y = p.y + dy;
        move(
          fit(
            a.size
              ? { ...p, w: p.w + dx, h: p.h + dy }
              : {
                  ...p,
                  x: x < 14 ? 0 : x + p.w > innerWidth - 14 ? innerWidth - p.w : x,
                  y: y < 14 ? 0 : y + p.h > innerHeight - 72 ? innerHeight - p.h - 58 : y,
                },
          ),
        );
      }}
      onLostPointerCapture={() => (drag.current = undefined)}
    >
      <header onPointerDown={(e) => start(e)}>
        <strong>{label}</strong>
        {full ? (
          <button className={id === 'ai' ? '' : 'd17-wide'} onClick={() => desk.navigate(id, true)}>
            {t('浮窗看盘', 'Float on chart')}
          </button>
        ) : (
          <>
            <button className="d17-wide" title={t('最小化', 'Minimize')} onClick={() => fold(!min)}>
              {min ? label : <Minus size={15} />}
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
        <button title={t('关闭', 'Close')} onClick={() => desk.close(id)}>
          <X size={16} />
        </button>
      </header>
      <div className="d17-body">{children}</div>
      {!full && !max && <span className="grip" onPointerDown={(e) => start(e, true)} />}
    </section>
  );
}
