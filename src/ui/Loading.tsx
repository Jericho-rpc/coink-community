import { lazy, Suspense } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Ring } from 'ldrs/react';
import 'ldrs/react/Ring.css';
import Skeleton from 'react-loading-skeleton';
import 'react-loading-skeleton/dist/skeleton.css';
import * as Progress from '@radix-ui/react-progress';
import { Brand } from './Brand';
const Dust = lazy(() => import('./Thinking'));
export function Boot() {
  const reduced = useReducedMotion();
  return (
    <div className="ck-boot" role="status">
      <Brand size={40} />
      <div>
        <motion.em
          animate={reduced ? {} : { x: ['-100%', '240%'] }}
          transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
        />
      </div>
    </div>
  );
}
export function Placeholder() {
  return (
    <div className="ck-skeleton" aria-busy="true">
      <Skeleton
        count={3}
        baseColor="color-mix(in srgb,currentColor 10%,transparent)"
        highlightColor="color-mix(in srgb,currentColor 20%,transparent)"
        enableAnimation={!useReducedMotion()}
      />
    </div>
  );
}
export function Pending() {
  return useReducedMotion() ? <span>…</span> : <Ring size="18" color="currentColor" />;
}
export function Thinking() {
  const reduced = useReducedMotion();
  return reduced ? (
    <span>•••</span>
  ) : (
    <Suspense fallback={<Pending />}>
      <Dust />
    </Suspense>
  );
}
export function Steps({ done, total, label }: { done: number; total: number; label: string }) {
  return total > 0 ? (
    <Progress.Root className="ck-progress" aria-label={label} max={total} value={done}>
      <Progress.Indicator style={{ transform: 'translateX(' + ((100 * done) / total - 100) + '%)' }} />
    </Progress.Root>
  ) : null;
}
