import React, { useEffect, useRef } from 'react';

interface Interactive3DTiltProps {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  glareOpacity?: number;
  glareRadius?: string;
}

export const Interactive3DTilt: React.FC<Interactive3DTiltProps> = ({
  children,
  className = '',
  maxTilt = 5,
  glareOpacity = 0.14,
  glareRadius = 'rounded-2xl',
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const canTiltRef = useRef(false);
  const targetRef = useRef({ rx: 0, ry: 0, gx: 50, gy: 50, active: 0 });
  const currentRef = useRef({ rx: 0, ry: 0, gx: 50, gy: 50, active: 0 });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    canTiltRef.current = finePointer && !reduced;
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const scheduleTick = () => {
    if (rafRef.current !== null) return;
    const step = () => {
      const el = wrapperRef.current;
      const t = targetRef.current;
      const c = currentRef.current;
      c.rx += (t.rx - c.rx) * 0.14;
      c.ry += (t.ry - c.ry) * 0.14;
      c.gx += (t.gx - c.gx) * 0.18;
      c.gy += (t.gy - c.gy) * 0.18;
      c.active += (t.active - c.active) * 0.14;

      if (el) {
        el.style.transform = `perspective(1050px) rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg) translateZ(0)`;
        el.style.setProperty('--tilt-gx', `${c.gx.toFixed(1)}%`);
        el.style.setProperty('--tilt-gy', `${c.gy.toFixed(1)}%`);
        el.style.setProperty('--tilt-glare', (c.active * glareOpacity).toFixed(3));
      }

      const settled =
        Math.abs(t.rx - c.rx) < 0.03 &&
        Math.abs(t.ry - c.ry) < 0.03 &&
        Math.abs(t.active - c.active) < 0.01;

      if (!settled) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        if (el && t.active === 0) {
          el.style.transform = '';
          el.style.setProperty('--tilt-glare', '0');
        }
      }
    };
    rafRef.current = window.requestAnimationFrame(step);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canTiltRef.current || !wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    targetRef.current = {
      rx: (0.5 - py) * maxTilt * 2,
      ry: (px - 0.5) * maxTilt * 2,
      gx: px * 100,
      gy: py * 100,
      active: 1,
    };
    scheduleTick();
  };

  const handlePointerLeave = () => {
    if (!canTiltRef.current) return;
    targetRef.current = { rx: 0, ry: 0, gx: 50, gy: 50, active: 0 };
    scheduleTick();
  };

  return (
    <div
      ref={wrapperRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`tilt-3d-surface relative will-change-transform ${className}`}
    >
      {children}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-20 ${glareRadius}`}
        style={{
          opacity: 'var(--tilt-glare, 0)',
          background:
            'radial-gradient(420px circle at var(--tilt-gx, 50%) var(--tilt-gy, 50%), rgba(255,255,255,0.85), rgba(34,211,238,0.18) 28%, transparent 62%)',
          mixBlendMode: 'overlay',
        }}
      />
    </div>
  );
};

export default Interactive3DTilt;
