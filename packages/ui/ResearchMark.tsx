import { useLayoutEffect, useRef } from 'react';
import { EyeTracker } from './EyeTracker';

// The empty state and the composer have different parents. Carry only
// the last measured position across their handoff, scoped to this panel.
const origins = new WeakMap<Element, {box: DOMRect; time: number}>();
export function ResearchMark({small = false}: {small?: boolean}) {
  const mark = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = mark.current!;
    const panel = el.closest('.assistant-panel');
    if (!panel) return;
    if (!small) return () => {
      const box = el.getBoundingClientRect();
      if (box.width) origins.set(panel, {box, time: performance.now()});
    };
    const start = origins.get(panel);
    if (!start || performance.now() - start.time > 500 || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    origins.delete(panel);
    const end = el.getBoundingClientRect();
    if (!end.width) return;
    const {box} = start;
    const dx = box.left + box.width/2 - end.left - end.width/2;
    const dy = box.top + box.height/2 - end.top - end.height/2;
    const animation = el.animate([
      {transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + box.width/end.width + ')'},
      {transform: 'none'}
    ], {duration: 620, easing: 'cubic-bezier(.22,.8,.25,1)'});
    return () => animation.cancel();
  }, [small]);
  return <div ref={mark} className="research-mark" style={{position:'relative', zIndex:2, flex:'none', width:'fit-content', order: small ? 3 : undefined}}>
    <EyeTracker size={small ? 32 : 108} eyeScale={small ? 1.34 : 1} idle={small} within=".assistant-panel"/>
  </div>;
}
