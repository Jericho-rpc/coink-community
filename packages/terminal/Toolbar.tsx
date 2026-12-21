import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {useText} from '../../src/language';
export function Toolbar({ label, page, children }: { label: string; page: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null),
    tabs = useRef<HTMLElement>(null),
    [compact, collapse] = useState(false),
    [open, expand] = useState(false),
    t = useText();
  useLayoutEffect(() => {
    const box = root.current!,
      nav = tabs.current!;
    const measure = () => {
      if (open) return;
      collapse(nav.scrollWidth > box.clientWidth + 1);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    watch.observe(nav);
    measure();
    return () => watch.disconnect();
  }, [page, label, open]);
  useEffect(() => {
    const box = root.current!;
    const close = () => {
      expand(false);
      box.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((el) => (el.open = false));
    };
    const outside = (e: Event) => {
      if (!box.contains(e.target as Node)) close();
    };
    const keys = (e: KeyboardEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement) || target.matches('input,select,textarea')) return;
      const group = target.closest<HTMLDetailsElement>('details.terminal-group');
      if (!group || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      group.open = true;
      const items = Array.from(
        group.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),details>summary'),
      ).filter((el) => el.offsetWidth && el !== group.firstElementChild);
      const i = items.indexOf(target);
      const index =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : e.key === 'ArrowDown'
              ? (i + 1) % items.length
              : i < 1
                ? items.length - 1
                : i - 1;
      items[index]?.focus();
    };
    box.addEventListener('keydown', keys);
    document.addEventListener('focusin', outside);
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && box.querySelector('details[open],button[aria-expanded=true]')) {
        box.querySelector<HTMLElement>('details[open]>summary,button[aria-expanded=true]')?.focus();
        close();
      }
    };
    close();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    window.addEventListener('blur', close);
    return () => {
      box.removeEventListener('keydown', keys);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('blur', close);
    };
  }, [page]);
  return (
    <div ref={root} className="terminal-nav" data-fold={compact} data-open={open}>
      {compact && (
        <button
          className="nav-more"
          aria-label={t('更多工具', 'More tools')}
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          <span aria-hidden="true">•••</span>
          {t('更多', 'More')}
        </button>
      )}
      <nav
        ref={tabs}
        aria-label={label}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (
            target.closest('button') &&
            !target.closest('#coink-modules') &&
            !target.closest('[aria-pressed]')
          ) {
            expand(false);
            target.closest('details')?.removeAttribute('open');
          }
        }}
      >
        {children}
      </nav>
    </div>
  );
}
export function ToolGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details
      className="terminal-group"
      name="terminal-tools"
      onToggle={(e) => {
        const el = e.currentTarget;
        if (!el.open) return;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--left', Math.max(6, Math.min(rect.left, window.innerWidth - 266)) + 'px');
      }}
    >
      <summary>{label}</summary>
      <div className="terminal-options">{children}</div>
    </details>
  );
}
