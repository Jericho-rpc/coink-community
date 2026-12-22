// Bencho — Copyright (c) 2026 Lorenzo Cabra, MIT (Bencho.LICENSE.txt)
import './ToastStack.css';
import { useText } from './language';
import { createPortal } from 'react-dom';
import { type CSSProperties, useRef, useState, useCallback, useEffect } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { CircleCheck, CircleX, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";

/* ══ Toast stack ══════════════════════════════════════════
   Up to three toasts: the newest in front, the two before it
   tucked behind with a sliver of each showing above it, a step
   smaller each and a barely-there grey (the reference's tones). Point at the stack and it
   fans out into a list; move away and it gathers back up.

   ── ONE SPRING, THREE PLACES ────────────────────────────
   A toast's place is worked out from how far back it is and
   whether the stack is open, and Framer springs it there. Opening,
   closing, a toast leaving and the next arriving are all the same
   move — every toast heading for its new place on the same spring,
   a touch under critical so it settles with a hint of give.

   ── HOVER IS THE WHOLE FRAME ────────────────────────────
   The stack opens about its middle, so the front toast moves when
   it opens. Hovering the toasts themselves would let the list slide
   out from under the pointer and close again; the frame is the
   list's own size, so hovering it is hovering the list. Pointer
   over/out with a containment test rather than enter/leave, so the
   wall's demonstration — which dispatches its own pointer events,
   and leaves with no relatedTarget — opens and closes it too (the
   tilt card's note has the long version).

   CoinK: only real notifications enter the stack; actions are
   supplied by callers and never imply a successful payment. */

type Kind = 'success' | 'info' | 'error' | 'warning';
type Notification = { kind: Kind; title: string; body?: string; action?: {label: string; run: () => void} };
type Toast = Notification & {id: number};

const ICON: Record<Kind, LucideIcon> = {
  success: CircleCheck,
  info: Info,
  error: CircleX,
  warning: TriangleAlert,
};

export function useToasts() {
  /* front first; ids count up so a returning toast is a new element */
  const next = useRef(0);
  const [stack, setStack] = useState<Toast[]>([]);
  const toast = useCallback((message: string | Notification, kind: Kind = 'info') => {
    const item = typeof message === 'string' ? {kind, title: message} : message;
    const id = next.current++;
    setStack(s => [{...item, id}, ...s].slice(0, SHOWN));
  }, []);
  const dismiss = useCallback((id: number) => setStack(s => s.filter(t => t.id !== id)), []);
  return {stack, toast, dismiss};
}

const W = 300;
const H = 64;
const SHOWN = 3;
/* a touch under critical: it settles with a hint of give, no wobble */
const SPRING = { type: "spring", stiffness: 380, damping: 34, mass: 1 } as const;

export function ToastStack({stack, dismiss, peek = 14, gap = 10, corner = 20, timeout = 5000}: {
  stack: Toast[]; dismiss: (id: number) => void; peek?: number; gap?: number; corner?: number; timeout?: number;
}) {
  const t = useText();
  const closeLabel = t("关闭通知：", "Dismiss ");
  const still = useReducedMotion();
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = hover || focused;
  const first = stack[0]?.id;
  useEffect(() => {
    if (first == null) { setHover(false); setFocused(false); return; }
    if (open || !timeout) return;
    const timer = window.setTimeout(() => dismiss(first), timeout);
    return () => clearTimeout(timer);
  }, [first, open, timeout, dismiss]);
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        setHover(false);
        setFocused(false);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);
  // Anchor the front at the bottom. A closed stack must not intercept
  // clicks on the workspace in the space reserved for the open list.
  const count = Math.max(stack.length, 1);
  const FH = H + (count - 1) * (open ? H + gap : peek);
  const place = (k: number) => ({
    /* the list: front at the bottom, the rest above it */
    y: -k * (open ? H + gap : peek),
    /* the stack: front at the bottom, each one behind a peek higher
       and a step smaller, hanging from its top edge */
    scale: open ? 1 : 1 - k * 0.05,
  });
  return createPortal(
    <div
      ref={root}
      className="tst"
      role="region"
      aria-label={t('通知','Notifications')} aria-live="polite"
      data-open={open || undefined}
      style={{ width: W, height: stack.length ? FH : 0, ["--tst-r" as string]: `${corner}px` } as CSSProperties}
      onPointerOver={e => { if (e.pointerType !== 'touch') setHover(true); }}
      onPointerOut={e => {
        if (e.pointerType !== 'touch' && !(e.relatedTarget instanceof Node && root.current?.contains(e.relatedTarget))) setHover(false);
      }}
      onPointerDown={e => { if (e.pointerType === 'touch' && !(e.target as Element).closest('button')) setHover(h => !h); }}
      onFocus={e => { if (e.target.matches(':focus-visible')) setFocused(true); }}
      onBlur={e => { if (!root.current?.contains(e.relatedTarget)) setFocused(false); }}
      onKeyDown={e => { if (e.key === 'Escape') { setHover(false); setFocused(false); (e.target as HTMLElement).blur(); } }}
    >
      <AnimatePresence>
      {stack.map((t, k) => {
        const Icon = ICON[t.kind];

        const p = place(k);
        const front = k === 0;
        return (
          <motion.div
            key={t.id}
            className="tst-toast"
            data-kind={t.kind}
            data-front={front || undefined}
            style={{ height: H, zIndex: SHOWN - k }}
            /* a new one rises in from below the front */
            initial={still ? false : { y: 24, scale: 1, opacity: 0, x: 0 }}
            animate={{ ...p, opacity: 1, x: 0 }}
            exit={{ pointerEvents: "none", opacity: 0, x: still ? 0 : 60, transition: {duration: still ? 0 : 0.22, ease: [0.4, 0, 1, 1]} }}
            transition={still ? {duration: 0} : SPRING}
            aria-hidden={!open && !front ? true : undefined}
          >
            <span className="tst-icon"><Icon size={18} strokeWidth={2} aria-hidden="true" /></span>
            <span className="tst-text">
              <b title={t.title}>{t.title}</b>
              {t.body && <span title={t.body}>{t.body}</span>}
            </span>
            {t.action && (
              <button type="button" className="tst-act" tabIndex={open || front ? 0 : -1} onClick={() => { dismiss(t.id); t.action?.run(); }}>
                {t.action.label}
              </button>
            )}
            <button
              type="button"
              className="tst-x"
              aria-label={closeLabel + t.title}
              tabIndex={open || front ? 0 : -1}
              onClick={() => dismiss(t.id)}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </motion.div>
        );
      })}
      </AnimatePresence>
    </div>, document.body
  );
}
