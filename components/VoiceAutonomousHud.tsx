import React, { useEffect, useRef, useState } from 'react';
import { useVoiceOrchestrator } from '../context/VoiceContext';

const IconSparkles: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
  </svg>
);

const IconShieldAlert: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="M12 8v4M12 16h.01" />
  </svg>
);

const IconCheck: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

const IconMic: React.FC<{ muted?: boolean; className?: string }> = ({ muted, className = 'w-4 h-4' }) =>
  muted ? (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="2" y1="2" x2="22" y2="22" />
      <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
      <path d="M5 10v2a7 7 0 0 0 12 5" />
      <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
      <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  ) : (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  );

const IconMaximize: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const IconClose: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const VoiceAutonomousHud: React.FC = () => {
  const {
    isActive,
    isExpanded,
    isConnected,
    isConnecting,
    isMuted,
    orbPhase,
    volumeRef,
    spotlight,
    actionHistory,
    activeActionLabel,
    pendingConfirmation,
    expandVoiceMode,
    closeVoiceMode,
    toggleMute,
    resolvePendingConfirmation,
  } = useVoiceOrchestrator();

  const orbRef = useRef<HTMLButtonElement | null>(null);
  const [liveRect, setLiveRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  // Sync smooth calm aurora breathing level on the compact HUD orb
  useEffect(() => {
    if (!isActive || isExpanded) return;
    let rafId = 0;
    const tick = () => {
      if (orbRef.current) {
        const level = isConnected ? volumeRef.current : isConnecting ? 0.14 : 0;
        orbRef.current.style.setProperty('--voice-level', level.toFixed(3));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isActive, isExpanded, isConnected, isConnecting, volumeRef]);

  // Continuously track the live DOM spotlight target while it moves or scrolls
  useEffect(() => {
    if (!spotlight) {
      setLiveRect(null);
      return;
    }

    let rafId = 0;
    const syncRect = () => {
      if (spotlight.element && document.body.contains(spotlight.element)) {
        const r = spotlight.element.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) {
          setLiveRect({
            top: Math.max(4, r.top - 5),
            left: Math.max(4, r.left - 5),
            width: Math.min(window.innerWidth - 8, r.width + 10),
            height: Math.min(window.innerHeight - 8, r.height + 10),
          });
        }
      } else if (spotlight.rect) {
        setLiveRect(spotlight.rect);
      } else {
        setLiveRect(null);
      }
      rafId = window.requestAnimationFrame(syncRect);
    };

    rafId = window.requestAnimationFrame(syncRect);
    return () => window.cancelAnimationFrame(rafId);
  }, [spotlight]);

  if (!isActive) return null;

  const isWorking = isConnecting || orbPhase === 'thinking' || orbPhase === 'confirming';
  const statusCaption = pendingConfirmation
    ? `Confirm: ${pendingConfirmation.label}`
    : activeActionLabel ||
      (isConnecting
        ? 'Connecting voice operator...'
        : isMuted
        ? 'Microphone muted'
        : orbPhase === 'thinking'
        ? 'Executing on screen...'
        : orbPhase === 'speaking'
        ? 'Speaking...'
        : 'Listening — speak any command');

  const recentSteps = actionHistory.slice(0, 2);

  return (
    <>
      {/* 1. Live Element Spotlight Ring (tracks exact UI element being operated on screen) */}
      {!isExpanded && spotlight && liveRect && (
        <div
          data-voice-hud="true"
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-[9994] overflow-hidden"
        >
          <div
            style={{
              transform: `translate3d(${liveRect.left}px, ${liveRect.top}px, 0)`,
              width: `${liveRect.width}px`,
              height: `${liveRect.height}px`,
            }}
            className="absolute top-0 left-0 rounded-2xl border-2 border-indigo-400/95 shadow-[0_0_0_4px_rgba(99,102,241,0.22),0_0_32px_rgba(56,189,248,0.34)] transition-[transform,width,height] duration-200 ease-out"
          >
            <div className="absolute inset-0 rounded-2xl bg-indigo-500/[0.06]" />
            <div
              className={`absolute left-0 ${
                liveRect.top > 44 ? '-top-9' : 'top-full mt-2'
              } inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1020]/95 text-white text-[11px] font-semibold tracking-tight shadow-lg border border-indigo-400/40 whitespace-nowrap`}
            >
              <IconSparkles className="w-3 h-3 text-indigo-300 shrink-0" />
              <span>{spotlight.label}</span>
            </div>
          </div>
        </div>
      )}

      {/* 2. Floating Action HUD (docked cleanly at bottom center when workspace is visible) */}
      {!isExpanded && (
        <div
          data-voice-hud="true"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9995] w-[min(94vw,600px)] pointer-events-auto"
        >
          {/* Sensitive Action Confirmation Drawer (Deletes, Emails, Payments) */}
          {pendingConfirmation && (
            <div className="mb-2.5 rounded-2xl bg-[#0D1322]/96 backdrop-blur-xl border border-amber-400/35 px-4 py-3.5 text-white shadow-[0_18px_50px_rgba(0,0,0,0.45)]">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0 mt-0.5">
                  <IconShieldAlert className="w-4 h-4 text-amber-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold text-amber-200 tracking-tight">
                    Confirmation Required
                  </p>
                  <p className="text-[13px] font-medium text-white mt-0.5 leading-snug">
                    {pendingConfirmation.label}
                  </p>
                  {pendingConfirmation.reason && (
                    <p className="text-[11.5px] text-slate-300 mt-0.5 leading-snug">
                      {pendingConfirmation.reason}
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => resolvePendingConfirmation(true)}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      Confirm Action
                    </button>
                    <button
                      type="button"
                      onClick={() => resolvePendingConfirmation(false)}
                      className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-[12px] font-medium transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <span className="text-[11px] text-slate-400 ml-1 hidden sm:inline">
                      Or say “Yes, confirm” or “Cancel”
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Main Compact Floating Action Bar */}
          <div className="rounded-2xl bg-[#0B0F1B]/92 backdrop-blur-2xl border border-white/12 shadow-[0_20px_54px_rgba(0,0,0,0.42)] px-3.5 py-2.5 text-white">
            <div className="flex items-center gap-3">
              {/* Calm Aurora Orb Toggle */}
              <button
                ref={orbRef}
                type="button"
                onClick={expandVoiceMode}
                aria-label="Expand full voice canvas"
                title="Expand full voice view"
                className={`relative w-10 h-10 rounded-full shrink-0 flex items-center justify-center transition-transform duration-200 hover:scale-105 cursor-pointer ${
                  isWorking
                    ? 'bg-gradient-to-br from-indigo-500 via-blue-500 to-cyan-400 shadow-[0_0_20px_rgba(99,102,241,0.55)]'
                    : orbPhase === 'speaking'
                    ? 'bg-gradient-to-br from-emerald-400 via-teal-500 to-sky-500 shadow-[0_0_18px_rgba(16,185,129,0.45)]'
                    : 'bg-gradient-to-br from-slate-200 via-indigo-200 to-sky-300 shadow-[0_0_16px_rgba(148,163,184,0.35)]'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white/80 blur-[1px]" />
              </button>

              {/* Live Action Caption + Compact Step Trail */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      pendingConfirmation
                        ? 'bg-amber-400'
                        : isWorking
                        ? 'bg-indigo-400 animate-pulse'
                        : orbPhase === 'speaking'
                        ? 'bg-emerald-400'
                        : isMuted
                        ? 'bg-rose-400'
                        : 'bg-sky-300'
                    }`}
                  />
                  <p className="text-[13px] font-semibold text-white truncate tracking-tight">
                    {statusCaption}
                  </p>
                </div>

                {recentSteps.length > 0 && (
                  <div className="flex items-center gap-3 mt-1 overflow-hidden">
                    {recentSteps.map((step) => (
                      <span
                        key={step.id}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-300/90 truncate max-w-[48%]"
                      >
                        <IconCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                        <span className="truncate">{step.label}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Clean Utility Controls */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                  title={isMuted ? 'Unmute' : 'Mute'}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    isMuted
                      ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                      : 'bg-white/8 text-slate-200 hover:bg-white/14'
                  }`}
                >
                  <IconMic muted={isMuted} className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={expandVoiceMode}
                  aria-label="Expand voice mode"
                  title="Expand voice view"
                  className="w-8 h-8 rounded-xl bg-white/8 text-slate-200 hover:bg-white/14 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <IconMaximize className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={closeVoiceMode}
                  aria-label="Exit voice mode"
                  title="Stop voice mode"
                  className="w-8 h-8 rounded-xl bg-white/8 text-slate-300 hover:bg-rose-500/25 hover:text-rose-200 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <IconClose className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default VoiceAutonomousHud;
