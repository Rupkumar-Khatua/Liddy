import React, { useEffect, useRef } from 'react';
import { Voice3DOrb } from './Voice3DOrb';
import { useVoiceOrchestrator } from '../context/VoiceContext';
import { getSafeExternalHref } from '../utils/security';

export const LiveAdvisor: React.FC = () => {
  const {
    isActive,
    isConnected,
    isConnecting,
    isExpanded,
    orbPhase,
    volumeRef,
    permissionDenied,
    permissionNotice,
    pendingConfirmation,
    debugBadge,
    liveDraft,
    dismissLiveDraft,
    openDraftTargetView,
    collapseVoiceMode,
    closeVoiceMode,
    openVoiceMode,
    resolvePendingConfirmation,
  } = useVoiceOrchestrator();

  const innerHaloRef = useRef<HTMLDivElement | null>(null);
  const outerHaloRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isActive || !isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        collapseVoiceMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, isExpanded, collapseVoiceMode]);

  useEffect(() => {
    if (!isActive || !isExpanded) return;
    let rafId = 0;
    const updateHalos = () => {
      const level = isConnected ? volumeRef.current : isConnecting ? 0.14 : 0;
      if (innerHaloRef.current) {
        innerHaloRef.current.style.transform = `scale(${(1 + level * 0.44).toFixed(3)})`;
      }
      if (outerHaloRef.current) {
        outerHaloRef.current.style.transform = `scale(${(1 + level * 0.68).toFixed(3)})`;
      }
      rafId = window.requestAnimationFrame(updateHalos);
    };
    rafId = window.requestAnimationFrame(updateHalos);
    return () => window.cancelAnimationFrame(rafId);
  }, [isActive, isExpanded, isConnected, isConnecting, volumeRef]);

  if (!isActive || !isExpanded) return null;

  const isThinking = orbPhase === 'thinking';

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          collapseVoiceMode();
        }
      }}
      data-voice-hud="true"
      className="fixed inset-0 z-50 bg-[#05060B] flex items-center justify-center overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Voice mode"
    >
      {/* Unified Calm Aurora Rainbow Jelly Backdrop across listening and speaking */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-500 ease-out"
        style={{
          background: permissionDenied
            ? 'radial-gradient(circle at 50% 50%, rgba(244,63,94,0.24), rgba(15,23,42,0.4) 48%, #05060B 82%)'
            : 'radial-gradient(circle at 36% 40%, rgba(34,211,238,0.28), transparent 46%), radial-gradient(circle at 64% 38%, rgba(139,92,246,0.3), transparent 48%), radial-gradient(circle at 46% 66%, rgba(251,113,133,0.26), transparent 48%), radial-gradient(circle at 62% 62%, rgba(251,191,36,0.2), transparent 44%), radial-gradient(circle at 50% 50%, rgba(15,23,42,0.45), #05060B 82%)',
          opacity: isThinking ? 0.95 : 0.85,
        }}
      />

      {/* Top-Left Minimize to Live On-Screen HUD Button */}
      <button
        type="button"
        onClick={collapseVoiceMode}
        aria-label="Watch live actions on screen"
        title="Show workspace with Floating Action HUD"
        className="fixed top-5 left-5 sm:top-6 sm:left-6 z-30 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/18 border border-white/20 text-white text-xs font-medium backdrop-blur-xl flex items-center gap-2 transition-all duration-200 cursor-pointer active:scale-95 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
      >
        <span className="w-2 h-2 rounded-full bg-indigo-400" aria-hidden="true" />
        <span>Watch Live HUD</span>
      </button>

      {/* Single Top-Right Cross Leave Button */}
      <button
        type="button"
        onClick={closeVoiceMode}
        aria-label="Leave voice mode"
        title="Leave voice mode"
        className="fixed top-5 right-5 sm:top-6 sm:right-6 z-30 w-11 h-11 rounded-full bg-white/10 hover:bg-rose-500/85 border border-white/20 text-white backdrop-blur-xl flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-95 shadow-[0_8px_24px_rgba(0,0,0,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <svg
          className="w-5 h-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M5 5L19 19M19 5L5 19" />
        </svg>
      </button>

      {/* Centerpiece 3D Aurora Rainbow Jelly Kinetic Sphere */}
      <div className="relative z-10 flex flex-col items-center justify-center gap-6 pointer-events-auto">
        <div className="relative flex items-center justify-center">
          {/* Inner Harmonic Ring: Calm Aurora with subtle audio-reactive scale */}
          <div
            ref={innerHaloRef}
            className="absolute rounded-full pointer-events-none"
            style={{ width: '340px', height: '340px' }}
          >
            <div
              className="absolute inset-0 rounded-full transition-opacity duration-300 ease-out"
              style={{
                background:
                  'conic-gradient(from 0deg, rgba(34,211,238,0.46), rgba(139,92,246,0.46), rgba(251,113,133,0.46), rgba(251,191,36,0.44), rgba(34,211,238,0.46))',
                WebkitMask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
                mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
                opacity: isConnected ? (isThinking ? 0.85 : 0.62) : permissionDenied ? 0.5 : 0.28,
              }}
            />
          </div>

          {/* Outer Harmonic Ring: Calm Aurora with subtle audio-reactive scale */}
          <div
            ref={outerHaloRef}
            className="absolute rounded-full pointer-events-none"
            style={{ width: '436px', height: '436px' }}
          >
            <div
              className="absolute inset-0 rounded-full transition-opacity duration-300 ease-out"
              style={{
                background:
                  'conic-gradient(from 140deg, rgba(251,191,36,0.36), rgba(34,211,238,0.36), rgba(139,92,246,0.36), rgba(251,113,133,0.36), rgba(251,191,36,0.36))',
                WebkitMask:
                  'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 0.5px))',
                mask: 'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 0.5px))',
                opacity: isConnected ? (isThinking ? 0.68 : 0.4) : 0.16,
              }}
            />
          </div>

          <Voice3DOrb
            volume={0}
            volumeRef={volumeRef}
            isConnected={isConnected}
            orbPhase={orbPhase}
            size="full"
            onClick={() => {
              if (!isConnected && !isConnecting) {
                openVoiceMode({ expanded: true });
              }
            }}
          />
        </div>

        {permissionDenied && permissionNotice && (
          <div
            className="max-w-sm w-[90vw] rounded-2xl bg-neutral-900/95 border border-rose-400/35 text-white p-4 shadow-2xl space-y-3 text-center backdrop-blur-xl animate-enter"
            role="alert"
          >
            <p className="text-xs font-semibold text-rose-200">{permissionNotice.title}</p>
            <p className="text-[11px] leading-relaxed text-neutral-300">{permissionNotice.message}</p>
            <div className="flex items-center justify-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => openVoiceMode({ expanded: true })}
                className="flex-1 py-2 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-neutral-950 text-xs font-bold cursor-pointer transition-colors"
              >
                Retry Mic
              </button>
              {permissionNotice.isIframeBlocked && typeof window !== 'undefined' && getSafeExternalHref(window.location.href) && (
                <a
                  href={getSafeExternalHref(window.location.href)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold text-center transition-colors"
                >
                  Open in Full Tab
                </a>
              )}
              <button
                type="button"
                onClick={closeVoiceMode}
                className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-neutral-200 text-xs font-semibold cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {pendingConfirmation && (
          <div
            className="max-w-xs w-full rounded-2xl bg-neutral-900/95 border border-cyan-400/35 text-white p-4 shadow-2xl space-y-3 text-center backdrop-blur-xl"
            role="alertdialog"
            aria-label="Confirm deletion"
          >
            <p className="text-xs font-semibold text-neutral-100">
              Delete {pendingConfirmation.label}?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => resolvePendingConfirmation(true)}
                className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => resolvePendingConfirmation(false)}
                className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-neutral-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {liveDraft && !pendingConfirmation && (
          <div
            className="max-w-sm w-[90vw] rounded-2xl bg-neutral-950/90 border border-white/15 text-white p-4 shadow-2xl space-y-2.5 backdrop-blur-xl animate-enter"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      liveDraft.status === 'ready'
                        ? 'bg-emerald-400'
                        : liveDraft.status === 'generating'
                        ? 'bg-cyan-400 animate-pulse'
                        : 'bg-amber-400 animate-pulse'
                    }`}
                  />
                  <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                    {liveDraft.kind} · {liveDraft.status}
                  </span>
                </div>
                <p className="text-sm font-bold text-white truncate mt-1">{liveDraft.title}</p>
                <p className="text-xs text-neutral-300 mt-0.5">{liveDraft.stepLabel}</p>
              </div>
              <button
                type="button"
                onClick={dismissLiveDraft}
                aria-label="Dismiss draft card"
                className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/15 text-neutral-300 text-xs flex items-center justify-center cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {Object.keys(liveDraft.fields).length > 0 && (
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                {Object.entries(liveDraft.fields).slice(0, 6).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-white/5 border border-white/10 px-2.5 py-1.5 min-w-0">
                    <span className="block text-[9px] font-mono uppercase tracking-wider text-neutral-400 truncate">
                      {k}
                    </span>
                    <span className="block text-xs font-semibold text-neutral-100 truncate">
                      {v}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {liveDraft.summaryText && (
              <p className="text-[11px] leading-relaxed text-neutral-300 line-clamp-3 pt-1">
                {liveDraft.summaryText}
              </p>
            )}

            {liveDraft.targetView && liveDraft.status === 'ready' && (
              <button
                type="button"
                onClick={() => openDraftTargetView(liveDraft.targetView!)}
                className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-cyan-200 transition-colors cursor-pointer"
              >
                Open in {liveDraft.targetView === 'vision' ? 'Vision Studio' : liveDraft.targetView === 'invoices' ? 'Invoices' : liveDraft.targetView === 'agent' ? 'AI Agent' : liveDraft.targetView} →
              </button>
            )}
          </div>
        )}
      </div>

      {/* Transient Compact Diagnostic Badge when commands trigger in Voice Mode */}
      {debugBadge && (
        <div
          key={debugBadge.id}
          className={`fixed bottom-8 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-neutral-950/90 backdrop-blur-xl shadow-lg flex items-center gap-2 text-xs font-medium tracking-tight border animate-enter ${
            debugBadge.kind === 'error'
              ? 'border-rose-400/45 text-rose-200'
              : debugBadge.kind === 'action'
              ? 'border-cyan-400/40 text-cyan-100'
              : 'border-white/15 text-neutral-200'
          }`}
          role="status"
          aria-live="polite"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              debugBadge.kind === 'error'
                ? 'bg-rose-400'
                : debugBadge.kind === 'action'
                ? 'bg-cyan-400 animate-pulse'
                : 'bg-white/80'
            }`}
            aria-hidden="true"
          />
          <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-white/80 shrink-0">
            {debugBadge.stage}
          </span>
          <span className="truncate max-w-[260px]">{debugBadge.text}</span>
        </div>
      )}
    </div>
  );
};

export default LiveAdvisor;