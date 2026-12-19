import Particles, { ParticlesProvider } from '@tsparticles/react';
import { loadSlim } from '@tsparticles/slim';
import { useId, useMemo, useRef } from 'react';
export default function Dust() {
  const id = useId(),
    ref = useRef<HTMLSpanElement>(null);
  const options = useMemo(
    () => ({
      fullScreen: { enable: false },
      fpsLimit: 30,
      particles: {
        number: { value: 22, density: { enable: false } },
        color: {
          value: getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim() || '#49d7a0',
        },
        opacity: { value: { min: 0.3, max: 1 } },
        size: { value: { min: 0.7, max: 1.6 } },
        move: { enable: true, speed: 0.55 },
      },
    }),
    [],
  );
  return (
    <span aria-hidden="true" className="ck-particles" ref={ref}>
      <ParticlesProvider init={loadSlim}>
        <Particles id={'dust' + id.replace(/\W/g, '')} options={options} />
      </ParticlesProvider>
    </span>
  );
}
