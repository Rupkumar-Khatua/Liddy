import React, { useEffect, useRef } from 'react';
import { useFinMind } from '../context/FinMindContext';
import { WindowId } from '../types';

interface AdSlotProps {
  placementId: string;
  slotId?: string;
  onNavigateWindow?: (windowId: WindowId) => void;
  compact?: boolean;
}

declare global {
  interface Window {
    adsbygoogle?: any[];
  }
}

export const AdSlot: React.FC<AdSlotProps> = ({
  placementId,
  slotId,
  compact = false,
}) => {
  const { showAds, adsenseConfig, logAnalyticsEvent } = useFinMind();
  const hasLoggedRef = useRef(false);
  const pushedSlotRef = useRef<string | null>(null);

  const clientId = String(
    adsenseConfig.clientId || (import.meta as any).env?.VITE_ADSENSE_CLIENT_ID || ''
  ).trim();
  const targetSlotId = String(
    slotId ||
      (placementId.startsWith('landing')
        ? adsenseConfig.landingSlotId
        : adsenseConfig.workspaceSlotId) ||
      ''
  ).trim();
  const autoAdsEnabled = Boolean(adsenseConfig.autoAds);
  const canLoadScript = Boolean(
    showAds &&
      adsenseConfig.enabled &&
      /^ca-pub-\d{10,20}$/.test(clientId) &&
      (targetSlotId || autoAdsEnabled)
  );
  const canRenderUnit = Boolean(canLoadScript && /^\d{6,20}$/.test(targetSlotId));

  useEffect(() => {
    if (!canLoadScript) return;
    const scriptId = 'liddy-adsense-script';
    const expectedSrc = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
    const existing = document.getElementById(scriptId) as HTMLScriptElement | null;

    if (!existing) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.src = expectedSrc;
      document.head.appendChild(script);
    } else if (existing.src !== expectedSrc) {
      existing.src = expectedSrc;
    }
  }, [canLoadScript, clientId]);

  useEffect(() => {
    if (!canRenderUnit) return;
    const slotKey = `${clientId}:${targetSlotId}:${placementId}`;
    if (pushedSlotRef.current === slotKey) return;
    pushedSlotRef.current = slotKey;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // AdSense script initializes queue asynchronously once loaded
    }

    if (!hasLoggedRef.current) {
      hasLoggedRef.current = true;
      logAnalyticsEvent('ad_impression', placementId, 'google_adsense', 0.02);
    }
  }, [canRenderUnit, clientId, targetSlotId, placementId, logAnalyticsEvent]);

  if (!canRenderUnit) {
    return null;
  }

  return (
    <aside
      aria-label="Google AdSense placement"
      className={`w-full rounded-2xl border border-[#E5E5E5] dark:border-neutral-800/80 bg-white/85 dark:bg-neutral-900/75 px-5 ${
        compact ? 'py-3 min-h-[80px]' : 'py-4 min-h-[100px]'
      } transition-colors`}
    >
      <div className="w-full overflow-hidden">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-neutral-400 mb-1.5">
          <span>Advertisement</span>
          <span>Google AdSense</span>
        </div>
        <ins
          key={`${clientId}-${targetSlotId}-${placementId}`}
          className="adsbygoogle block"
          style={{ display: 'block', minHeight: compact ? '60px' : '84px' }}
          data-ad-client={clientId}
          data-ad-slot={targetSlotId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      </div>
    </aside>
  );
};

export default AdSlot;
