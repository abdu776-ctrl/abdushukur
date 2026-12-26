'use client';

import { useRef, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface TiltProps {
  children: ReactNode;
  className?: string;
  /** Largest turn at the edges, in degrees. */
  max?: number;
}

/**
 * Turns its content towards the mouse in 3D. Children with the `tilt-pop`
 * class stand out from the surface. The angles are CSS variables, so moving
 * the mouse never re-renders React; touch and reduced motion stay flat (see
 * globals.css).
 */
export function Tilt({ children, className, max = 8 }: TiltProps) {
  const ref = useRef<HTMLDivElement>(null);

  function turn(event: PointerEvent) {
    const el = ref.current;
    if (!el || event.pointerType !== 'mouse') return;
    const box = el.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    el.style.setProperty('--ry', `${x * 2 * max}deg`);
    el.style.setProperty('--rx', `${-y * 2 * max}deg`);
  }

  function reset() {
    ref.current?.style.removeProperty('--ry');
    ref.current?.style.removeProperty('--rx');
  }

  return (
    <div ref={ref} className={cn('tilt', className)} onPointerMove={turn} onPointerLeave={reset}>
      {children}
    </div>
  );
}
