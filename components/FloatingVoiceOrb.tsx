import React, { useEffect, useRef } from 'react';
import { useVoiceOrchestrator } from '../context/VoiceContext';

export const FloatingVoiceOrb: React.FC = () => {
  const {
    isActive,
    isExpanded,
    isConnected,
    isConnecting,
    orbPhase,
    volumeRef,
    expandVoiceMode,
  } = useVoiceOrchestrator();

  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isActive || isExpanded) return;
    let rafId = 0;
    const syncLevel = () => {
      if (btnRef.current) {
        const level = isConnected ? volumeRef.current : isConnecting ? 0.16 : 0;
        btnRef.current.style.setProperty('--voice-level', level.toFixed(3));
      }
      rafId = window.requestAnimationFrame(syncLevel);
    };
    rafId = window.requestAnimationFrame(syncLevel);
    return () => window.cancelAnimationFrame(rafId);
  }, [isActive, isExpanded, isConnected, isConnecting, volumeRef]);

  if (!isActive || isExpanded) {
    return null;
  }

  const isBlueOrb =
    isConnecting ||
    orbPhase === 'thinking' ||
    orbPhase === 'confirming';

  return (
    <button
      ref={btnRef}
      type="button"
      onClick={expandVoiceMode}
      aria-label="Expand voice mode"
      className={`voice-dock-orb ${isBlueOrb ? 'voice-dock-orb--active' : 'voice-dock-orb--idle'}`}
    >
      <span className="voice-dock-orb__halo voice-dock-orb__halo--idle" aria-hidden="true" />
      <span className="voice-dock-orb__halo voice-dock-orb__halo--active" aria-hidden="true" />
      <span className="voice-dock-orb__shell voice-dock-orb__shell--idle" aria-hidden="true" />
      <span className="voice-dock-orb__shell voice-dock-orb__shell--active" aria-hidden="true" />
      <span className="voice-dock-orb__core voice-dock-orb__core--idle" aria-hidden="true" />
      <span className="voice-dock-orb__core voice-dock-orb__core--active" aria-hidden="true" />
    </button>
  );
};

export default FloatingVoiceOrb;
