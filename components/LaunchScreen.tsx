import React, { useCallback, useEffect, useRef, useState } from 'react';
import { acquireBodyScrollLock } from '../utils/scrollLock';

interface LaunchScreenProps {
  onComplete: () => void;
}

export const LaunchScreen: React.FC<LaunchScreenProps> = ({ onComplete }) => {
  const [phase, setPhase] = useState<'active' | 'exit'>('active');
  const [progress, setProgress] = useState(14);
  const onCompleteRef = useRef(onComplete);
  const completedRef = useRef(false);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const finish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  useEffect(() => {
    const releaseLock = acquireBodyScrollLock();

    const rafProgress = window.requestAnimationFrame(() => {
      setProgress(100);
    });

    const exitTimer = window.setTimeout(() => {
      setPhase('exit');
    }, 1150);

    const completeTimer = window.setTimeout(() => {
      finish();
    }, 1520);

    const failsafeTimer = window.setTimeout(() => {
      finish();
    }, 1900);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPhase('exit');
        finish();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      releaseLock();
      window.cancelAnimationFrame(rafProgress);
      window.clearTimeout(exitTimer);
      window.clearTimeout(completeTimer);
      window.clearTimeout(failsafeTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [finish]);

  return (
    <div
      onClick={() => {
        setPhase('exit');
        finish();
      }}
      role="status"
      aria-label="Loading Liddy workspace"
      translate="no"
      className={`notranslate fixed inset-0 z-[9999] flex flex-col items-center justify-center text-white select-none overflow-hidden cursor-pointer transition-all duration-350 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        phase === 'exit' ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        background: 'radial-gradient(circle at 50% 42%, #131622 0%, #07080D 52%, #040508 100%)',
      }}
    >
      {/* Subtle architectural grid floor receding in 3D perspective */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[-20%] bottom-[-18%] h-[58%]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.045) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          transform: 'perspective(540px) rotateX(68deg)',
          maskImage: 'radial-gradient(ellipse 60% 75% at 50% 30%, #000 0%, transparent 78%)',
          WebkitMaskImage: 'radial-gradient(ellipse 60% 75% at 50% 30%, #000 0%, transparent 78%)',
        }}
      />

      {/* Volumetric overhead Aurora light bloom */}
      <div
        aria-hidden="true"
        className="liddy-launch-bloom pointer-events-none absolute w-[620px] h-[620px] rounded-full blur-[90px]"
        style={{
          background:
            'radial-gradient(circle at 42% 42%, rgba(34,211,238,0.2) 0%, rgba(139,92,246,0.24) 32%, rgba(251,113,133,0.12) 56%, rgba(251,191,36,0.06) 72%, transparent 82%)',
        }}
      />

      {/* Diagonal volumetric cinema light beam sweeping across the stage */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="liddy-launch-beam absolute -top-1/2 left-1/2 h-[220%] w-[260px]" />
      </div>

      {/* Main 3D Stage Assembly */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 max-w-md">
        <div
          className="relative w-44 h-44 flex items-center justify-center mb-5"
          style={{ perspective: '920px' }}
        >
          {/* Tilted 3D Orbiting Hairline Ring A (Cyan → Violet) */}
          <div
            aria-hidden="true"
            className="liddy-launch-ring-a pointer-events-none absolute w-40 h-40 rounded-full"
            style={{
              background:
                'conic-gradient(from 40deg, rgba(34,211,238,0.92), rgba(139,92,246,0.82), transparent 55%, rgba(34,211,238,0.28), rgba(34,211,238,0.92))',
              WebkitMask:
                'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 0.5px))',
              mask: 'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 0.5px))',
            }}
          />

          {/* Tilted 3D Orbiting Hairline Ring B (Rose → Amber) */}
          <div
            aria-hidden="true"
            className="liddy-launch-ring-b pointer-events-none absolute w-[132px] h-[132px] rounded-full"
            style={{
              background:
                'conic-gradient(from 210deg, rgba(251,113,133,0.86), rgba(251,191,36,0.78), transparent 58%, rgba(139,92,246,0.28), rgba(251,113,133,0.86))',
              WebkitMask:
                'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 0.5px))',
              mask: 'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 0.5px))',
            }}
          />

          {/* Soft plinth floor contact shadow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 w-20 h-4 rounded-full blur-md bg-black/75"
          />

          {/* 3D-Angled Obsidian Emblem Plinth with specular sheen sweep */}
          <div
            className="liddy-launch-plinth relative w-[86px] h-[86px] rounded-[24px] flex items-center justify-center border border-white/20 shadow-[0_32px_70px_-16px_rgba(0,0,0,0.85),0_0_44px_-8px_rgba(99,102,241,0.45),inset_0_1px_1px_rgba(255,255,255,0.34)] overflow-hidden"
            style={{
              background:
                'linear-gradient(145deg, #232634 0%, #11131B 48%, #07080D 100%)',
              transformStyle: 'preserve-3d',
            }}
          >
            {/* Top curved rim glass highlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 28% 18%, rgba(255,255,255,0.24) 0%, rgba(34,211,238,0.08) 28%, transparent 58%)',
              }}
            />

            {/* Diagonal moving specular sheen sweep */}
            <div
              aria-hidden="true"
              className="liddy-launch-sheen pointer-events-none absolute inset-y-[-30%] w-10"
            />

            {/* Official Liddy Platinum + Indigo Monogram */}
            <svg
              className="w-[46px] h-[46px] relative z-10 drop-shadow-[0_6px_16px_rgba(99,102,241,0.38)]"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M6 5C6 4.44772 6.44772 4 7 4H12C12.5523 4 13 4.44772 13 5V22H24C24.5523 22 25 22.4477 25 23V27C25 27.5523 24.5523 28 24 28H7C6.44772 28 6 27.5523 6 27V5Z"
                fill="url(#launch_liddy_platinum)"
              />
              <path
                d="M13 14L22 5C22.3905 4.60948 23.0237 4.60948 23.4142 5L26 7.58579C26.3905 7.97631 26.3905 8.60948 26 9L18 17H13V14Z"
                fill="url(#launch_liddy_accent)"
              />
              <circle cx="24.5" cy="14.5" r="2.1" fill="#22D3EE" />
              <defs>
                <linearGradient
                  id="launch_liddy_platinum"
                  x1="6"
                  y1="4"
                  x2="25"
                  y2="28"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop stopColor="#FFFFFF" />
                  <stop offset="0.52" stopColor="#E2E8F0" />
                  <stop offset="1" stopColor="#94A3B8" />
                </linearGradient>
                <linearGradient
                  id="launch_liddy_accent"
                  x1="13"
                  y1="5"
                  x2="26"
                  y2="17"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop stopColor="#22D3EE" />
                  <stop offset="0.48" stopColor="#8B5CF6" />
                  <stop offset="1" stopColor="#6366F1" />
                </linearGradient>
              </defs>
            </svg>
          </div>
        </div>

        {/* Kinetic Typography Reveal */}
        <h1 className="liddy-launch-rise-1 font-display text-[36px] sm:text-[42px] font-bold tracking-[-0.035em] leading-[1.05] text-white mb-2.5">
          Liddy
        </h1>

        <p className="liddy-launch-rise-2 text-[13.5px] font-medium text-slate-300/80 tracking-[0.01em] max-w-xs">
          Daily Finance, Investments &amp; Billing Companion
        </p>

        {/* Luminous Hairline Aurora Progress Beam */}
        <div
          className="liddy-launch-rise-3 mt-8 w-36 h-[2px] rounded-full bg-white/10 overflow-hidden"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full transition-all duration-[980ms] ease-[cubic-bezier(0.16,1,0.3,1)] shadow-[0_0_12px_rgba(34,211,238,0.65)]"
            style={{
              width: `${progress}%`,
              background:
                'linear-gradient(90deg, #22D3EE 0%, #8B5CF6 42%, #FB7185 74%, #FBBF24 100%)',
            }}
          />
        </div>
      </div>
    </div>
  );
};
