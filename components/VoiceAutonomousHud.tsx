import React, { useEffect, useRef, useState } from 'react';
import { useVoiceOrchestrator } from '../context/VoiceContext';

const ORB_SIZE = 58;
const EDGE_MARGIN = 16;
const DEFAULT_OFFSET = 22;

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

function getDefaultOrbPosition(): { x: number; y: number } {
  if (typeof window === 'undefined') {
    return { x: 24, y: 24 };
  }
  return {
    x: Math.max(EDGE_MARGIN, window.innerWidth - ORB_SIZE - DEFAULT_OFFSET),
    y: Math.max(EDGE_MARGIN, window.innerHeight - ORB_SIZE - DEFAULT_OFFSET),
  };
}

function clampOrbPosition(x: number, y: number): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - ORB_SIZE - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - ORB_SIZE - EDGE_MARGIN);
  return {
    x: Math.min(maxX, Math.max(EDGE_MARGIN, x)),
    y: Math.min(maxY, Math.max(EDGE_MARGIN, y)),
  };
}

export const VoiceAutonomousHud: React.FC = () => {
  const {
    isActive,
    isExpanded,
    isConnected,
    orbPhase,
    volumeRef,
    spotlight,
    pendingConfirmation,
    expandVoiceMode,
    resolvePendingConfirmation,
  } = useVoiceOrchestrator();

  const [position, setPosition] = useState<{ x: number; y: number }>(getDefaultOrbPosition);
  const [isDragging, setIsDragging] = useState(false);

  const hasUserMovedRef = useRef(false);
  const orbWrapRef = useRef<HTMLDivElement | null>(null);
  const orbRef = useRef<HTMLDivElement | null>(null);
  const livePosRef = useRef<{ x: number; y: number }>(position);
  const spotlightBoxRef = useRef<HTMLDivElement | null>(null);
  const spotlightLabelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  livePosRef.current = position;

  // Keep orb neatly in bottom-right default (or clamped inside viewport if dragged) on resize
  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => {
        const next = hasUserMovedRef.current
          ? clampOrbPosition(prev.x, prev.y)
          : getDefaultOrbPosition();
        livePosRef.current = next;
        return next;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Reset to clean bottom-right default each time Voice Mode starts fresh
  useEffect(() => {
    if (isActive && !hasUserMovedRef.current) {
      const def = getDefaultOrbPosition();
      livePosRef.current = def;
      setPosition(def);
    }
    if (!isActive) {
      hasUserMovedRef.current = false;
      setIsDragging(false);
      dragStateRef.current = null;
    }
  }, [isActive]);

  // Smooth CSS custom property sync for live audio pulse without React re-renders
  useEffect(() => {
    if (!isActive || isExpanded) return;
    let rafId = 0;
    const tick = () => {
      if (orbRef.current) {
        const level = isConnected ? Math.max(0, Math.min(1, volumeRef.current)) : 0;
        orbRef.current.style.setProperty('--voice-level', level.toFixed(3));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isActive, isExpanded, isConnected, volumeRef]);

  // Track the live DOM spotlight target via direct DOM mutations (zero 60fps React re-renders during scroll)
  useEffect(() => {
    if (!spotlight || isExpanded) return;
    let rafId = 0;

    const applyBox = (rect: { top: number; left: number; width: number; height: number } | null) => {
      const box = spotlightBoxRef.current;
      if (!box) return;
      if (!rect || rect.width <= 4 || rect.height <= 4) {
        box.style.opacity = '0';
        return;
      }
      box.style.opacity = '1';
      box.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
      if (spotlightLabelRef.current) {
        if (rect.top > 44) {
          spotlightLabelRef.current.style.top = '-2.25rem';
          spotlightLabelRef.current.style.marginTop = '0';
        } else {
          spotlightLabelRef.current.style.top = '100%';
          spotlightLabelRef.current.style.marginTop = '0.5rem';
        }
      }
    };

    const syncRect = () => {
      if (spotlight.element && document.body.contains(spotlight.element)) {
        const r = spotlight.element.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) {
          applyBox({
            top: Math.max(4, r.top - 5),
            left: Math.max(4, r.left - 5),
            width: Math.min(window.innerWidth - 8, r.width + 10),
            height: Math.min(window.innerHeight - 8, r.height + 10),
          });
        } else {
          applyBox(null);
        }
      } else if (spotlight.rect) {
        applyBox(spotlight.rect);
      } else {
        applyBox(null);
      }
      rafId = window.requestAnimationFrame(syncRect);
    };

    rafId = window.requestAnimationFrame(syncRect);
    return () => window.cancelAnimationFrame(rafId);
  }, [spotlight, isExpanded]);

  // Keep grab/grabbing hand cursor steady even if pointer moves faster than the orb during drag
  useEffect(() => {
    if (!isDragging) return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };
  }, [isDragging]);

  if (!isActive) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: livePosRef.current.x,
      originY: livePosRef.current.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      hasUserMovedRef.current = true;
    }
    if (drag.moved) {
      const clamped = clampOrbPosition(drag.originX + dx, drag.originY + dy);
      livePosRef.current = clamped;
      if (orbWrapRef.current) {
        orbWrapRef.current.style.left = `${clamped.x}px`;
        orbWrapRef.current.style.top = `${clamped.y}px`;
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const wasMoved = drag.moved;
    const finalPos = livePosRef.current;
    dragStateRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (wasMoved) {
      setPosition(finalPos);
    } else {
      expandVoiceMode();
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const finalPos = livePosRef.current;
    dragStateRef.current = null;
    setIsDragging(false);
    setPosition(finalPos);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  // Compute safe popover coordinates for sensitive action confirmation near the orb
  const confirmWidth = 312;
  const confirmLeft =
    typeof window !== 'undefined'
      ? Math.min(
          Math.max(12, position.x + ORB_SIZE - confirmWidth),
          Math.max(12, window.innerWidth - confirmWidth - 12)
        )
      : 16;
  const placeConfirmBelow = position.y < 210;
  const confirmTop = placeConfirmBelow ? position.y + ORB_SIZE + 12 : Math.max(12, position.y - 176);

  return (
    <>
      {/* 1. Non-blocking Live Element Spotlight Ring (ref-updated, never intercepts scroll) */}
      {!isExpanded && spotlight && (
        <div
          data-voice-hud="true"
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-[9994] overflow-hidden"
        >
          <div
            ref={spotlightBoxRef}
            style={{ opacity: 0 }}
            className="absolute top-0 left-0 rounded-2xl border-2 border-cyan-400/95 shadow-[0_0_0_4px_rgba(139,92,246,0.24),0_0_28px_rgba(34,211,238,0.34)] will-change-[transform,width,height]"
          >
            <div className="absolute inset-0 rounded-2xl bg-violet-500/[0.06]" />
            <div
              ref={spotlightLabelRef}
              className="absolute left-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1020]/95 text-white text-[11px] font-semibold tracking-tight shadow-lg border border-cyan-400/40 whitespace-nowrap"
            >
              <IconSparkles className="w-3 h-3 text-cyan-300 shrink-0" />
              <span>{spotlight.label}</span>
            </div>
          </div>
        </div>
      )}

      {/* 2. Sensitive Action Confirmation Card (only shown when confirming deletes, emails, or payments) */}
      {!isExpanded && pendingConfirmation && (
        <div
          data-voice-hud="true"
          style={{
            left: `${confirmLeft}px`,
            top: `${confirmTop}px`,
            width: `${confirmWidth}px`,
          }}
          className="fixed z-[9996] pointer-events-auto rounded-2xl bg-[#0D1322]/96 backdrop-blur-xl border border-amber-400/40 px-4 py-3.5 text-white shadow-[0_18px_50px_rgba(0,0,0,0.48)]"
          role="alertdialog"
          aria-label="Confirm sensitive action"
        >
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
                  className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[12px] font-semibold transition-colors cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => resolvePendingConfirmation(false)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-[12px] font-medium transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Small Draggable Voice Orb (clean Aurora look, smooth drag & hand cursor, defaults bottom-right) */}
      {!isExpanded && (
        <div
          ref={orbWrapRef}
          data-voice-hud="true"
          style={{
            left: `${livePosRef.current.x}px`,
            top: `${livePosRef.current.y}px`,
            width: `${ORB_SIZE}px`,
            height: `${ORB_SIZE}px`,
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              expandVoiceMode();
            }
          }}
          aria-label="Voice mode orb (drag to move, click to expand)"
          className={`fixed z-[9995] select-none touch-none flex items-center justify-center rounded-full ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div
            ref={orbRef}
            className={`voice-dock-orb pointer-events-none ${
              isDragging ? 'voice-dock-orb--dragging' : ''
            } ${
              orbPhase === 'thinking' || orbPhase === 'speaking' || orbPhase === 'confirming'
                ? 'voice-dock-orb--active'
                : ''
            }`}
          >
            <div className="voice-dock-orb__halo voice-dock-orb__halo--idle" aria-hidden="true" />
            <div className="voice-dock-orb__halo voice-dock-orb__halo--active" aria-hidden="true" />
            <div className="voice-dock-orb__shell voice-dock-orb__shell--idle" aria-hidden="true" />
            <div className="voice-dock-orb__shell voice-dock-orb__shell--active" aria-hidden="true" />
            <div className="voice-dock-orb__core voice-dock-orb__core--idle" aria-hidden="true" />
            <div className="voice-dock-orb__core voice-dock-orb__core--active" aria-hidden="true" />
          </div>
        </div>
      )}
    </>
  );
};

export default VoiceAutonomousHud;
