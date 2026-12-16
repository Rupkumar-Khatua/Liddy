import React, { useEffect, useRef, useState } from 'react';
import { useVoiceOrchestrator } from '../context/VoiceContext';
import { Voice3DOrb } from './Voice3DOrb';

const ORB_SIZE = 64;
const EDGE_MARGIN = 16;
const DEFAULT_OFFSET = 24;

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

const IconClose: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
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
    activeActionLabel,
    pendingConfirmation,
    expandVoiceMode,
    closeVoiceMode,
    resolvePendingConfirmation,
  } = useVoiceOrchestrator();

  const [position, setPosition] = useState<{ x: number; y: number }>(getDefaultOrbPosition);
  const [isDragging, setIsDragging] = useState(false);
  const [liveRect, setLiveRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  const hasUserMovedRef = useRef(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  // Keep orb neatly in bottom-right default (or clamped inside viewport if dragged) on resize
  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) =>
        hasUserMovedRef.current ? clampOrbPosition(prev.x, prev.y) : getDefaultOrbPosition()
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Reset to clean bottom-right default each time Voice Mode starts fresh
  useEffect(() => {
    if (isActive && !hasUserMovedRef.current) {
      setPosition(getDefaultOrbPosition());
    }
    if (!isActive) {
      hasUserMovedRef.current = false;
      setIsDragging(false);
      dragStateRef.current = null;
    }
  }, [isActive]);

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

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 5) {
      drag.moved = true;
      hasUserMovedRef.current = true;
    }
    if (drag.moved) {
      setPosition(clampOrbPosition(drag.originX + dx, drag.originY + dy));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const wasMoved = drag.moved;
    dragStateRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (!wasMoved) {
      expandVoiceMode();
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);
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
            className="absolute top-0 left-0 rounded-2xl border-2 border-cyan-400/95 shadow-[0_0_0_4px_rgba(139,92,246,0.24),0_0_32px_rgba(34,211,238,0.34)] transition-[transform,width,height] duration-200 ease-out"
          >
            <div className="absolute inset-0 rounded-2xl bg-violet-500/[0.06]" />
            <div
              className={`absolute left-0 ${
                liveRect.top > 44 ? '-top-9' : 'top-full mt-2'
              } inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1020]/95 text-white text-[11px] font-semibold tracking-tight shadow-lg border border-cyan-400/40 whitespace-nowrap`}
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

      {/* 3. Small Draggable Floating Aurora Orb (defaults bottom-right, freely movable anywhere) */}
      {!isExpanded && (
        <div
          data-voice-hud="true"
          style={{
            transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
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
          aria-label="Voice mode orb — drag to move or click to expand"
          title={activeActionLabel ? `${activeActionLabel} · Drag to move or click to expand` : 'Drag to move · Click to open Voice Mode'}
          className={`fixed top-0 left-0 z-[9995] group select-none touch-none flex items-center justify-center rounded-full ${
            isDragging
              ? 'cursor-grabbing scale-105'
              : 'cursor-grab hover:scale-105 transition-transform duration-150'
          }`}
        >
          <Voice3DOrb
            volume={0}
            volumeRef={volumeRef}
            isConnected={isConnected}
            orbPhase={orbPhase}
            size="mini"
            className="pointer-events-none"
          />

          {/* Subtle hover-only quick exit dot */}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              closeVoiceMode();
            }}
            aria-label="Exit voice mode"
            title="Stop Voice Mode"
            className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#0B0F1B]/90 hover:bg-rose-500 border border-white/25 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 shadow-md cursor-pointer"
          >
            <IconClose className="w-2.5 h-2.5" />
          </button>
        </div>
      )}
    </>
  );
};

export default VoiceAutonomousHud;
