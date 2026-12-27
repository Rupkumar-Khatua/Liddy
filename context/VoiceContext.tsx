import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { WindowId, StockHolding, PaymentRegion } from '../types';
import { useFinMind, ThemeMode } from './FinMindContext';
import { computeInvoiceTotals } from '../utils/financeMath';
import { SUPPORTED_LANGUAGES } from '../services/localization';
import {
  resampleTo16kHz,
  floatTo16BitPcmBase64,
  calculateRmsVolume,
} from '../utils/audioResampler';
import {
  diagnoseMediaAccessFailure,
  MediaBlockDiagnosis,
} from '../utils/mediaPermissions';
import { generateSecureId, generateSecureDigits } from '../utils/security';
import {
  SpotlightPayload,
  inspectVisibleScreen,
  scrollScreenAutonomous,
  clickElementAutonomous,
  fillFieldAutonomous,
  closeActiveModalAutonomous,
} from '../utils/autonomousDomOperator';
import {
  detectRequestedExportFormat,
  exportInvoiceInFormat,
  exportReportInFormat,
  exportSlidesInFormat,
  exportSvgElementAsFormat,
  exportTransactionsInFormat,
} from '../utils/universalExporter';
import { ExportFormat } from '../types';
import { VoiceAutonomousHud } from '../components/VoiceAutonomousHud';
import { queryFinanceAgent } from '../services/geminiService';
import { forceResetBodyScrollLock, getActiveScrollLockCount } from '../utils/scrollLock';

export type VoiceOrbPhase = 'listening' | 'thinking' | 'speaking' | 'confirming';

export type VoiceDebugStage =
  | 'session'
  | 'keyword'
  | 'thinking'
  | 'tool_call'
  | 'exec'
  | 'done'
  | 'error';

export interface VoiceDebugBadge {
  id: number;
  stage: VoiceDebugStage;
  text: string;
  kind: 'action' | 'error' | 'info';
}

export interface VoiceLiveDraft {
  id: number;
  kind: 'invoice' | 'slides' | 'mindmap' | 'report' | 'transaction';
  status: 'collecting' | 'generating' | 'ready';
  title: string;
  stepLabel: string;
  fields: Record<string, string>;
  targetView?: WindowId;
  summaryText?: string;
}

export interface PendingDeleteConfirmation {
  callId: string;
  targetType:
    | 'transaction'
    | 'invoice'
    | 'holding'
    | 'all_transactions'
    | 'send_email'
    | 'initiate_payment';
  targetId?: string;
  label: string;
  reason?: string;
  payload?: Record<string, any>;
}

export interface VoiceActionStep {
  id: number;
  label: string;
  at: number;
}

interface VoiceContextType {
  isActive: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  isExpanded: boolean;
  isMuted: boolean;
  orbPhase: VoiceOrbPhase;
  volume: number;
  volumeRef: React.MutableRefObject<number>;
  permissionDenied: boolean;
  permissionNotice: MediaBlockDiagnosis | null;
  pendingConfirmation: PendingDeleteConfirmation | null;
  debugBadge: VoiceDebugBadge | null;
  liveDraft: VoiceLiveDraft | null;
  spotlight: SpotlightPayload | null;
  actionHistory: VoiceActionStep[];
  activeActionLabel: string | null;
  dismissLiveDraft: () => void;
  openDraftTargetView: (view: WindowId) => void;
  openVoiceMode: (opts?: { expanded?: boolean }) => void;
  closeVoiceMode: () => void;
  expandVoiceMode: () => void;
  collapseVoiceMode: () => void;
  toggleMute: () => void;
  resolvePendingConfirmation: (confirmed: boolean) => void;
}

const VoiceContext = createContext<VoiceContextType | undefined>(undefined);

const VALID_WINDOWS = new Set<WindowId>([
  'home',
  'overview',
  'expenses',
  'invoices',
  'scanner',
  'markets',
  'agent',
  'vision',
  'pricing',
  'settings',
  'profile',
  'admin',
]);

const WINDOW_LABELS: Record<WindowId, string> = {
  home: 'Home',
  overview: 'Overview',
  expenses: 'Expenses',
  invoices: 'Invoices',
  scanner: 'Bill Scanner',
  markets: 'Markets',
  agent: 'AI Agent',
  vision: 'Vision Studio',
  pricing: 'Pricing',
  settings: 'Settings',
  profile: 'Profile',
  admin: 'Admin',
};

function mapViewAlias(raw: string): WindowId {
  const key = String(raw || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!key) return 'overview';
  if (VALID_WINDOWS.has(key as WindowId)) return key as WindowId;

  if (/\b(ai|agent|copilot|advisor|cfo|chat)\b/.test(key)) return 'agent';
  if (/\b(vision|mindmap|mind map|slides|deck|presentation|room|video|studio)\b/.test(key)) return 'vision';
  if (/\b(scan|scanner|ocr|receipt)\b/.test(key)) return 'scanner';
  if (/\b(invoice|invoices|billing|bill|bills)\b/.test(key)) return 'invoices';
  if (/\b(expense|expenses|transaction|transactions|spending|ledger)\b/.test(key)) return 'expenses';
  if (/\b(stock|stocks|market|markets|portfolio|watchlist|trade|ticker)\b/.test(key)) return 'markets';
  if (/\b(pricing|price|plan|plans|upgrade|checkout|pro)\b/.test(key)) return 'pricing';
  if (/\b(setting|settings|theme|pref|preferences|dark|light)\b/.test(key)) return 'settings';
  if (/\b(profile|account)\b/.test(key)) return 'profile';
  if (/\b(overview|dashboard|summary|cashflow)\b/.test(key)) return 'overview';
  if (/\b(home|landing|welcome)\b/.test(key)) return 'home';

  return 'overview';
}

function formatToolDebugLabel(name: string, args: Record<string, any>): string {
  switch (name) {
    case 'navigate_to_view': {
      const targetRaw = String(args?.view || args?.tab || 'overview');
      const lower = targetRaw.toLowerCase().trim();
      if (lower === 'voice' || lower === 'orb') return 'Opening Voice Mode';
      return `Opening ${WINDOW_LABELS[mapViewAlias(targetRaw)]}`;
    }
    case 'open_stock_view':
      return `Opening ${String(args?.symbol || 'Stock').toUpperCase().slice(0, 12)}`;
    case 'update_workspace_settings':
      return 'Updating Settings';
    case 'update_live_draft':
      return String(args?.stepLabel || args?.title || 'Updating Draft').slice(0, 26);
    case 'get_workspace_state':
      return 'Inspecting Workspace';
    case 'list_supported_languages':
      return 'Checking Languages';
    case 'close_view': {
      const t = String(args?.target || args?.view || '').trim();
      return t ? `Closing ${t}` : 'Closing View';
    }
    case 'run_agent_prompt':
      return 'Running AI Agent';
    case 'add_transaction':
      return `Logging ${String(args?.merchant || 'Expense').slice(0, 18)}`;
    case 'update_transaction':
      return 'Updating Expense';
    case 'create_invoice':
      return `Creating Invoice`;
    case 'mark_invoice_paid':
      return 'Marking Paid';
    case 'update_stock_holding':
      return `Updating ${String(args?.symbol || 'Stock').toUpperCase().slice(0, 10)}`;
    case 'manage_watchlist':
      return `${String(args?.action || '').toLowerCase() === 'remove' ? 'Unwatching' : 'Watching'} ${String(args?.symbol || 'Stock').toUpperCase().slice(0, 10)}`;
    case 'create_vision_mindmap':
      return 'Creating Mind Map';
    case 'create_vision_slides':
      return 'Creating Slide Deck';
    case 'get_stock_price':
      return `Checking ${String(args?.symbol || 'Quote').toUpperCase().slice(0, 10)}`;
    case 'get_financial_summary':
      return 'Reading Overview';
    case 'get_billing_summary':
      return 'Reading Invoices';
    case 'get_portfolio_summary':
      return 'Reading Portfolio';
    case 'scroll_screen':
      return args?.targetText
        ? `Scrolling to ${String(args.targetText).slice(0, 22)}`
        : `Scrolling ${String(args?.direction || 'down')}`;
    case 'inspect_screen':
      return 'Reading Screen';
    case 'click_ui_element':
      return `Clicking ${String(args?.label || args?.target || 'Control').slice(0, 20)}`;
    case 'fill_form_field':
      return `Filling ${String(args?.field || 'Field').slice(0, 20)}`;
    case 'close_modal':
      return 'Closing Popup';
    case 'download_content_in_format':
      return `Exporting ${String(args?.format || 'file').toUpperCase()}`;
    case 'generate_and_export_content':
      return `Generating ${String(args?.contentType || 'Content')} (${String(args?.format || 'PDF').toUpperCase()})`;
    case 'request_delete_confirmation':
    case 'request_sensitive_confirmation':
      return 'Awaiting Confirmation';
    case 'confirm_pending_delete':
    case 'confirm_sensitive_action':
      return args?.confirmed ? 'Action Confirmed' : 'Action Cancelled';
    case 'exit_voice_mode':
      return 'Exiting Voice';
    default:
      return name.replace(/_/g, ' ');
  }
}

interface VoiceProviderProps {
  activeWindow: WindowId;
  onNavigateWindow: (windowId: WindowId) => void;
  children: React.ReactNode;
}

export const VoiceProvider: React.FC<VoiceProviderProps> = ({
  activeWindow,
  onNavigateWindow,
  children,
}) => {
  const {
    transactions,
    invoices,
    goals,
    watchlist,
    stockPortfolio,
    currencySymbol,
    themeMode,
    currentLanguage,
    paymentRegion,
    setThemeMode,
    setLanguage,
    setCurrencySymbol,
    setPaymentRegion,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    clearAllTransactions,
    addInvoice,
    deleteInvoice,
    markInvoicePaid,
    applyAgentLedgerOperations,
    updateStockPortfolio,
    addToWatchlist,
    removeFromWatchlist,
    logAnalyticsEvent,
  } = useFinMind();

  const [isActive, setIsActive] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isExpanded, setIsExpanded] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [orbPhase, setOrbPhase] = useState<VoiceOrbPhase>('listening');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [permissionNotice, setPermissionNotice] = useState<MediaBlockDiagnosis | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingDeleteConfirmation | null>(null);
  const [debugBadge, setDebugBadge] = useState<VoiceDebugBadge | null>(null);
  const [liveDraft, setLiveDraft] = useState<VoiceLiveDraft | null>(null);
  const [spotlight, setSpotlight] = useState<SpotlightPayload | null>(null);
  const [actionHistory, setActionHistory] = useState<VoiceActionStep[]>([]);
  const [activeActionLabel, setActiveActionLabel] = useState<string | null>(null);
  const isMutedRef = useRef(false);
  isMutedRef.current = isMuted;
  const volumeRef = useRef<number>(0);
  const orbDockRef = useRef<HTMLButtonElement | null>(null);
  const orbPhaseRef = useRef<VoiceOrbPhase>('listening');
  orbPhaseRef.current = orbPhase;
  const isModelThinkingRef = useRef(false);
  const activeToolCountRef = useRef(0);
  const toolHoldUntilRef = useRef(0);
  const debugTimerRef = useRef<number | null>(null);
  const spotlightTimerRef = useRef<number | null>(null);
  const debugSeqRef = useRef<number>(0);
  const draftSeqRef = useRef<number>(0);
  const spotlightSeqRef = useRef<number>(0);
  const stepSeqRef = useRef<number>(0);

  const audioContextRef = useRef<AudioContext | null>(null);
  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const closingAudioContextsRef = useRef<WeakSet<AudioContext>>(new WeakSet());
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const fallbackActiveRef = useRef<boolean>(false);
  const liveOpenReceivedRef = useRef<boolean>(false);
  const liveOpenTimerRef = useRef<number | null>(null);
  const speechRecRef = useRef<any>(null);
  const fallbackSpeakIntervalRef = useRef<number | null>(null);
  const fallbackBusyRef = useRef<boolean>(false);

  const safeCloseAudioContext = useCallback((ctx: AudioContext | null | undefined) => {
    if (!ctx) return;
    if (ctx.state === 'closed' || closingAudioContextsRef.current.has(ctx)) return;
    closingAudioContextsRef.current.add(ctx);
    try {
      const result = ctx.close();
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {}
  }, []);

  const stopSmartFallback = useCallback(() => {
    fallbackActiveRef.current = false;
    fallbackBusyRef.current = false;
    if (liveOpenTimerRef.current !== null) {
      window.clearTimeout(liveOpenTimerRef.current);
      liveOpenTimerRef.current = null;
    }
    if (fallbackSpeakIntervalRef.current !== null) {
      window.clearInterval(fallbackSpeakIntervalRef.current);
      fallbackSpeakIntervalRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onresult = null;
        speechRecRef.current.onerror = null;
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {}
      speechRecRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }, []);
  const inputSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const workletBlobUrlRef = useRef<string | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const outputNodeRef = useRef<GainNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputTimeDataRef = useRef<Float32Array | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionRunIdRef = useRef<number>(0);
  const lastVolumeUpdateRef = useRef<number>(0);
  const micVolumeRef = useRef<number>(0);
  const exitTimerRef = useRef<number | null>(null);
  const prevActiveWindowRef = useRef<WindowId>(activeWindow);

  // Refs for latest workspace callbacks & data so WS handlers never close over stale state
  const stateRef = useRef({
    activeWindow,
    transactions,
    invoices,
    goals,
    watchlist,
    stockPortfolio,
    currencySymbol,
    themeMode,
    currentLanguage,
    paymentRegion,
    pendingConfirmation,
    isExpanded,
  });
  stateRef.current = {
    activeWindow,
    transactions,
    invoices,
    goals,
    watchlist,
    stockPortfolio,
    currencySymbol,
    themeMode,
    currentLanguage,
    paymentRegion,
    pendingConfirmation,
    isExpanded,
  };

  const actionsRef = useRef({
    onNavigateWindow,
    setThemeMode,
    setLanguage,
    setCurrencySymbol,
    setPaymentRegion,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    clearAllTransactions,
    addInvoice,
    deleteInvoice,
    markInvoicePaid,
    applyAgentLedgerOperations,
    updateStockPortfolio,
    addToWatchlist,
    removeFromWatchlist,
  });
  actionsRef.current = {
    onNavigateWindow,
    setThemeMode,
    setLanguage,
    setCurrencySymbol,
    setPaymentRegion,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    clearAllTransactions,
    addInvoice,
    deleteInvoice,
    markInvoicePaid,
    applyAgentLedgerOperations,
    updateStockPortfolio,
    addToWatchlist,
    removeFromWatchlist,
  };

  const pushDebugEvent = useCallback(
    (
      stage: VoiceDebugStage,
      text: string,
      kind: 'action' | 'error' | 'info' = 'info',
      detail?: unknown
    ) => {
      const tag = stage.toUpperCase();
      if (kind === 'error') {
        console.error(`[VoiceOrchestrator][${tag}] ${text}`, detail ?? '');
      } else {
        console.log(`[VoiceOrchestrator][${tag}] ${text}`, detail ?? '');
      }
      if (debugTimerRef.current) {
        window.clearTimeout(debugTimerRef.current);
      }
      const nextId = ++debugSeqRef.current;
      setDebugBadge({ id: nextId, stage, text, kind });
      debugTimerRef.current = window.setTimeout(() => {
        setDebugBadge((prev) => (prev && prev.id === nextId ? null : prev));
      }, 4000);
    },
    []
  );

  const stopMediaTracks = (stream?: MediaStream | null) => {
    if (!stream) return;
    try {
      stream.getTracks().forEach((track) => track.stop());
    } catch {}
  };

  const cleanupAudioGraph = useCallback(() => {
    if (debugTimerRef.current) {
      window.clearTimeout(debugTimerRef.current);
      debugTimerRef.current = null;
    }
    if (exitTimerRef.current) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {}
      workletNodeRef.current = null;
    }
    if (workletBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(workletBlobUrlRef.current);
      } catch {}
      workletBlobUrlRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {}
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {}
      silentGainRef.current = null;
    }
    if (inputSourceRef.current) {
      try {
        inputSourceRef.current.disconnect();
      } catch {}
      inputSourceRef.current = null;
    }
    stopMediaTracks(mediaStreamRef.current);
    mediaStreamRef.current = null;

    if (inputAudioContextRef.current) {
      const ctxToClose = inputAudioContextRef.current;
      inputAudioContextRef.current = null;
      safeCloseAudioContext(ctxToClose);
    }

    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }

    sourcesRef.current.forEach((s) => {
      try {
        s.stop();
        s.disconnect();
      } catch {}
    });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;

    stopSmartFallback();
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      try {
        const suspendResult = audioContextRef.current.suspend();
        if (suspendResult && typeof suspendResult.catch === 'function') {
          suspendResult.catch(() => {});
        }
      } catch {}
    }
  }, [safeCloseAudioContext, stopSmartFallback]);

  const closeVoiceMode = useCallback(() => {
    console.log('[VoiceOrchestrator] Closing voice mode.');
    sessionRunIdRef.current += 1;
    cleanupAudioGraph();
    isModelThinkingRef.current = false;
    activeToolCountRef.current = 0;
    toolHoldUntilRef.current = 0;
    micVolumeRef.current = 0;
    volumeRef.current = 0;
    if (orbDockRef.current) {
      orbDockRef.current.style.setProperty('--voice-level', '0');
    }
    setIsActive(false);
    setIsConnected(false);
    setIsConnecting(false);
    setIsMuted(false);
    setPermissionDenied(false);
    setPermissionNotice(null);
    setPendingConfirmation(null);
    setDebugBadge(null);
    setLiveDraft(null);
    orbPhaseRef.current = 'listening';
    setOrbPhase('listening');
  }, [cleanupAudioGraph]);

  const dismissLiveDraft = useCallback(() => {
    setLiveDraft(null);
  }, []);

  const openDraftTargetView = useCallback((view: WindowId) => {
    actionsRef.current.onNavigateWindow(view);
    setIsExpanded(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      if (mediaStreamRef.current) {
        try {
          mediaStreamRef.current.getAudioTracks().forEach((track) => {
            track.enabled = !next;
          });
        } catch {}
      }
      if (next) {
        micVolumeRef.current = 0;
      }
      return next;
    });
  }, []);

  // Monitor audio playback RMS + drive 60fps orb CSS amplitude directly via DOM ref (zero React tree churn)
  useEffect(() => {
    if (!isActive || !isConnected) return;
    let rafId = 0;
    const tick = () => {
      const analyser = outputAnalyserRef.current;
      const buf = outputTimeDataRef.current;
      let outRms = 0;
      if (analyser && buf && sourcesRef.current.size > 0) {
        analyser.getFloatTimeDomainData(buf);
        outRms = calculateRmsVolume(buf);
      }
      const isSpeakingNow = sourcesRef.current.size > 0 && outRms > 0.006;
      const rawTarget = Math.min(1, Math.max(micVolumeRef.current * 1.4, outRms * 2.6));
      const prevVol = volumeRef.current;
      const coeff = rawTarget > prevVol ? 0.52 : 0.24;
      const smoothed = prevVol + (rawTarget - prevVol) * coeff;
      volumeRef.current = smoothed;
      if (orbDockRef.current) {
        orbDockRef.current.style.setProperty('--voice-level', smoothed.toFixed(3));
      }

      const now = performance.now();
      const nextPhase: VoiceOrbPhase = stateRef.current.pendingConfirmation
        ? 'confirming'
        : isSpeakingNow
        ? 'speaking'
        : activeToolCountRef.current > 0 || isModelThinkingRef.current || now < toolHoldUntilRef.current
        ? 'thinking'
        : 'listening';

      if (nextPhase !== orbPhaseRef.current) {
        orbPhaseRef.current = nextPhase;
        setOrbPhase(nextPhase);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isActive, isConnected]);

  // Auto-collapse expanded voice overlay only when the user actually navigates to a different workspace window
  useEffect(() => {
    const prevWin = prevActiveWindowRef.current;
    if (prevWin !== activeWindow) {
      prevActiveWindowRef.current = activeWindow;
      if (isActive && activeWindow !== 'agent' && isExpanded) {
        setIsExpanded(false);
      }
    }
  }, [activeWindow, isActive, isExpanded]);

  // Sync live financial context snapshot to server WebSocket whenever workspace data updates
  const sendContextSnapshot = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const s = stateRef.current;
    try {
      ws.send(
        JSON.stringify({
          type: 'context_sync',
          snapshot: {
            activeWindow: s.activeWindow,
            currencySymbol: s.currencySymbol,
            transactions: s.transactions.slice(0, 120),
            invoices: s.invoices.slice(0, 60),
            watchlist: s.watchlist.slice(0, 30),
            stockPortfolio: s.stockPortfolio,
            goalsCount: s.goals.length,
          },
        })
      );
    } catch {}
  }, []);

  useEffect(() => {
    if (isConnected) {
      sendContextSnapshot();
    }
  }, [isConnected, activeWindow, transactions, invoices, stockPortfolio, watchlist, goals.length, currencySymbol, sendContextSnapshot]);

  const triggerSpotlight = useCallback(
    (label: string, actionType: SpotlightPayload['actionType'], el: HTMLElement | null) => {
      if (spotlightTimerRef.current) window.clearTimeout(spotlightTimerRef.current);
      const rect =
        el && document.body.contains(el)
          ? (() => {
              const r = el.getBoundingClientRect();
              return r.width > 4 && r.height > 4
                ? { top: r.top - 5, left: r.left - 5, width: r.width + 10, height: r.height + 10 }
                : null;
            })()
          : null;
      setSpotlight({
        id: ++spotlightSeqRef.current,
        label,
        actionType,
        rect,
        element: el,
      });
      spotlightTimerRef.current = window.setTimeout(() => {
        setSpotlight(null);
      }, 2400);
    },
    []
  );

  const recordActionStep = useCallback((label: string) => {
    const clean = String(label || '').trim().slice(0, 56);
    if (!clean) return;
    setActionHistory((prev) => [{ id: ++stepSeqRef.current, label: clean, at: Date.now() }, ...prev].slice(0, 6));
  }, []);

  const executeDestructiveDeletion = useCallback((conf: PendingDeleteConfirmation) => {
    const acts = actionsRef.current;
    const s = stateRef.current;
    if (conf.targetType === 'send_email') {
      const to = String(conf.payload?.to || conf.targetId || '').trim();
      const subject = String(conf.payload?.subject || conf.label || 'Workspace Update').trim();
      const body = String(conf.payload?.body || '').trim();
      window.dispatchEvent(
        new CustomEvent('liddy:voice-confirmed-email', {
          detail: { to, subject, body },
        })
      );
      if (to && to.includes('@')) {
        const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        const a = document.createElement('a');
        a.href = mailto;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => a.remove(), 300);
      }
      return { status: 'email_dispatched', to, subject };
    }
    if (conf.targetType === 'initiate_payment') {
      const invoiceId = String(conf.targetId || conf.payload?.invoiceId || '');
      const method = String(conf.payload?.paymentMethod || 'PAYPAL');
      if (invoiceId) {
        const matched = s.invoices.find((inv) => inv.id === invoiceId || inv.invoiceNumber === invoiceId);
        if (matched) {
          acts.markInvoicePaid(matched.id, method);
          return {
            status: 'payment_recorded',
            invoiceNumber: matched.invoiceNumber,
            amount: matched.grandTotal,
            method,
          };
        }
      }
      window.dispatchEvent(
        new CustomEvent('liddy:voice-confirmed-payment', {
          detail: conf.payload || { targetId: conf.targetId, label: conf.label },
        })
      );
      return { status: 'payment_initiated', label: conf.label };
    }
    if (conf.targetType === 'all_transactions') {
      acts.clearAllTransactions();
      return { status: 'deleted', count: s.transactions.length, label: conf.label };
    }
    if (conf.targetType === 'transaction') {
      const target =
        s.transactions.find((t) => t.id === conf.targetId) ||
        s.transactions.find((t) =>
          t.merchant.toLowerCase().includes((conf.targetId || conf.label || '').toLowerCase())
        );
      if (!target) {
        return { status: 'not_found', message: 'Transaction not found.' };
      }
      acts.deleteTransaction(target.id);
      return { status: 'deleted', id: target.id, merchant: target.merchant, amount: target.amount };
    }
    if (conf.targetType === 'invoice') {
      const target =
        s.invoices.find((inv) => inv.id === conf.targetId || inv.invoiceNumber === conf.targetId) ||
        s.invoices.find((inv) =>
          inv.clientName.toLowerCase().includes((conf.targetId || conf.label || '').toLowerCase())
        );
      if (!target) {
        return { status: 'not_found', message: 'Invoice not found.' };
      }
      acts.deleteInvoice(target.id);
      return { status: 'deleted', id: target.id, invoiceNumber: target.invoiceNumber, clientName: target.clientName };
    }
    if (conf.targetType === 'holding') {
      const sym = String(conf.targetId || conf.label || '').toUpperCase().trim();
      const nextHoldings = (s.stockPortfolio?.holdings || []).filter(
        (h) => h.symbol.toUpperCase() !== sym && !h.name.toUpperCase().includes(sym)
      );
      const totalValue = nextHoldings.reduce(
        (sum, h) => sum + (Number(h.currentPrice) || Number(h.avgPrice) || 0) * (Number(h.shares) || 0),
        0
      );
      const totalInvested = nextHoldings.reduce(
        (sum, h) => sum + (Number(h.avgPrice) || 0) * (Number(h.shares) || 0),
        0
      );
      acts.updateStockPortfolio({
        ...s.stockPortfolio,
        holdings: nextHoldings,
        totalValue,
        totalInvested,
        updatedAt: new Date().toISOString(),
      });
      return { status: 'deleted', symbol: sym };
    }
    return { status: 'not_supported' };
  }, []);

  const executeClientTool = useCallback(
    async (callId: string, name: string, args: Record<string, any>): Promise<any> => {
      const s = stateRef.current;
      const acts = actionsRef.current;
      const execStart = performance.now();
      activeToolCountRef.current += 1;
      toolHoldUntilRef.current = execStart + 750;
      const friendlyStep = formatToolDebugLabel(name, args);
      setActiveActionLabel(friendlyStep);
      if (orbPhaseRef.current !== 'confirming') {
        orbPhaseRef.current = 'thinking';
        setOrbPhase('thinking');
      }
      console.log(
        `[VoiceOrchestrator][EXEC] Starting tool=${name} id=${callId} activeWindow=${s.activeWindow} args=`,
        args
      );

      // Always collapse from full-screen voice overlay into the small draggable orb while following instructions
      const keepFullScreenTools = new Set(['exit_voice_mode']);
      if (!keepFullScreenTools.has(name) && !(name === 'navigate_to_view' && ['voice', 'orb'].includes(String(args?.view || '').toLowerCase()))) {
        setIsExpanded(false);
        if (getActiveScrollLockCount() === 0) {
          forceResetBodyScrollLock();
        }
      }

      try {
        switch (name) {
          case 'navigate_to_view': {
            const rawTarget = String(args?.view || args?.tab || 'overview').toLowerCase().trim();
            if (rawTarget === 'voice' || rawTarget === 'orb') {
              setIsExpanded(true);
              console.log('[VoiceOrchestrator][EXEC] navigate_to_view expanded voice orb');
              return { ok: true, activeWindow: 'voice' };
            }
            const targetView = mapViewAlias(rawTarget);
            console.log(
              `[VoiceOrchestrator][EXEC] navigate_to_view raw="${rawTarget}" -> targetView="${targetView}" (from="${s.activeWindow}")`
            );
            acts.onNavigateWindow(targetView);
            setIsExpanded(false);
            return { ok: true, activeWindow: targetView };
          }

          case 'open_stock_view': {
            const symbol = String(args?.symbol || args?.ticker || '').trim().slice(0, 40);
            if (!symbol) return { ok: false, error: 'Stock symbol or company name is required.' };
            (window as any).__liddyPendingStockSymbol = symbol;
            acts.onNavigateWindow('markets');
            setIsExpanded(false);
            window.setTimeout(() => {
              window.dispatchEvent(new CustomEvent('liddy:open-stock-view', { detail: { symbol } }));
            }, 140);
            return { ok: true, openedStock: symbol, activeWindow: 'markets' };
          }

          case 'get_workspace_state': {
            return {
              ok: true,
              activeWindow: s.activeWindow,
              themeMode: s.themeMode,
              language: s.currentLanguage,
              currencySymbol: s.currencySymbol,
              paymentRegion: s.paymentRegion,
              transactionsCount: s.transactions.length,
              invoicesCount: s.invoices.length,
              holdingsCount: s.stockPortfolio?.holdings?.length || 0,
              watchlistCount: s.watchlist.length,
            };
          }

          case 'list_supported_languages': {
            return {
              ok: true,
              currentLanguage: s.currentLanguage,
              languages: SUPPORTED_LANGUAGES.map((l) => ({
                code: l.code,
                name: l.name,
                nativeName: l.nativeName,
              })),
            };
          }

          case 'update_workspace_settings': {
            const applied: Record<string, string> = {};
            if (args?.themeMode) {
              const tRaw = String(args.themeMode).toLowerCase().trim();
              const nextTheme: ThemeMode =
                tRaw.includes('dark') ? 'dark' : tRaw.includes('light') ? 'light' : 'system';
              acts.setThemeMode(nextTheme);
              applied.themeMode = nextTheme;
            }
            if (args?.language) {
              const langQuery = String(args.language).toLowerCase().trim();
              const matched = SUPPORTED_LANGUAGES.find(
                (l) =>
                  l.code.toLowerCase() === langQuery ||
                  l.name.toLowerCase() === langQuery ||
                  l.nativeName.toLowerCase() === langQuery ||
                  l.name.toLowerCase().includes(langQuery)
              );
              if (matched) {
                acts.setLanguage(matched.code);
                applied.language = `${matched.name} (${matched.code})`;
              } else {
                return {
                  ok: false,
                  error: `Language "${args.language}" is not in the supported workspace list.`,
                  supportedLanguages: SUPPORTED_LANGUAGES.map((l) => l.name),
                };
              }
            }
            if (args?.currencySymbol) {
              const sym = String(args.currencySymbol).trim().slice(0, 6);
              if (sym) {
                acts.setCurrencySymbol(sym);
                applied.currencySymbol = sym;
              }
            }
            if (args?.paymentRegion) {
              const regRaw = String(args.paymentRegion).toUpperCase().trim();
              const nextRegion: PaymentRegion =
                regRaw === 'IN' || regRaw.includes('INDIA') ? 'IN' : 'INTL';
              acts.setPaymentRegion(nextRegion);
              applied.paymentRegion = nextRegion;
            }
            if (args?.openView === true) {
              acts.onNavigateWindow('settings');
              setIsExpanded(false);
            }
            return { ok: true, applied };
          }

          case 'update_live_draft': {
            const statusRaw = String(args?.status || 'collecting').toLowerCase();
            if (statusRaw === 'cleared') {
              setLiveDraft(null);
              return { ok: true, cleared: true };
            }
            const kindRaw = String(args?.kind || 'invoice').toLowerCase();
            const kind: VoiceLiveDraft['kind'] = ['invoice', 'slides', 'mindmap', 'report', 'transaction'].includes(kindRaw)
              ? (kindRaw as VoiceLiveDraft['kind'])
              : 'invoice';
            const status: VoiceLiveDraft['status'] =
              statusRaw === 'generating' || statusRaw === 'ready' ? statusRaw : 'collecting';
            let parsedFields: Record<string, string> = {};
            try {
              const rawObj =
                typeof args?.fieldsJson === 'string' && args.fieldsJson.trim()
                  ? JSON.parse(args.fieldsJson)
                  : typeof args?.fields === 'object' && args.fields
                  ? args.fields
                  : {};
              if (rawObj && typeof rawObj === 'object') {
                for (const [k, v] of Object.entries(rawObj)) {
                  if (v !== undefined && v !== null && String(v).trim() !== '') {
                    parsedFields[String(k).slice(0, 32)] = String(v).slice(0, 80);
                  }
                }
              }
            } catch {}
            const nextTargetView = args?.targetView ? mapViewAlias(String(args.targetView)) : undefined;
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind,
              status,
              title: String(args?.title || `Live ${kind}`).slice(0, 64),
              stepLabel: String(args?.stepLabel || 'Gathering options').slice(0, 100),
              fields: parsedFields,
              targetView: nextTargetView,
            });
            return { ok: true, draftStatus: status, fieldCount: Object.keys(parsedFields).length };
          }

          case 'close_view': {
            const targetRaw = String(args?.target || args?.view || '').toLowerCase().trim();
            if (targetRaw === 'voice' || targetRaw === 'orb' || targetRaw === 'assistant') {
              if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
              exitTimerRef.current = window.setTimeout(() => {
                closeVoiceMode();
              }, 600);
              return { ok: true, closed: 'voice' };
            }
            const fallbackView: WindowId = 'overview';
            acts.onNavigateWindow(fallbackView);
            setIsExpanded(false);
            return { ok: true, closed: targetRaw || s.activeWindow, activeWindow: fallbackView };
          }

          case 'run_agent_prompt': {
            const promptText = String(args?.prompt || args?.instruction || '').trim();
            if (!promptText) {
              return { ok: false, error: 'Prompt instruction is required.' };
            }
            const modeRaw = String(args?.mode || 'agent').toLowerCase();
            const mode = ['chat', 'web', 'agent', 'ocr'].includes(modeRaw) ? modeRaw : 'agent';
            const payload = { id: generateSecureId('va_', 6), prompt: promptText, mode };
            if (args?.openView === true) {
              (window as any).__liddyPendingVoiceAgentCommand = payload;
              acts.onNavigateWindow('agent');
              setIsExpanded(false);
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('liddy:voice-agent-command', { detail: payload }));
              }, 140);
              return { ok: true, dispatchedToAgent: true, mode, prompt: promptText };
            }
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind: 'report',
              status: 'generating',
              title: 'AI Agent Analysis',
              stepLabel: 'Running financial computation...',
              fields: { Prompt: promptText.slice(0, 54), Mode: mode.toUpperCase() },
              targetView: 'agent',
            });
            const resp = await fetch('/api/gemini/agent', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                prompt: promptText,
                mode,
                financialContext: {
                  currencySymbol: s.currencySymbol,
                  transactions: s.transactions.slice(0, 120),
                  invoices: s.invoices.slice(0, 60),
                  watchlist: s.watchlist.slice(0, 30),
                  stockPortfolio: s.stockPortfolio,
                  goalsCount: s.goals.length,
                },
              }),
            });
            const data = await resp.json().catch(() => null);
            if (!resp.ok || !data?.text) {
              setLiveDraft(null);
              return { ok: false, error: data?.error || 'Agent analysis failed.' };
            }
            if (data.ledgerOperations) {
              acts.applyAgentLedgerOperations(data.ledgerOperations);
            }
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind: 'report',
              status: 'ready',
              title: 'AI Agent Report Ready',
              stepLabel: 'Completed in background',
              fields: {
                Mode: mode.toUpperCase(),
                Charts: String(Array.isArray(data.charts) ? data.charts.length : 0),
              },
              targetView: 'agent',
              summaryText: String(data.text).slice(0, 180),
            });
            return {
              ok: true,
              executedInPlace: true,
              summary: String(data.text).slice(0, 900),
              activatedTools: data.activatedTools || [],
            };
          }

          case 'add_transaction': {
            const merchant = String(args?.merchant || 'Expense').trim().slice(0, 120);
            const amount = Math.max(0, Number(args?.amount) || 0);
            const category = String(args?.category || 'General').trim().slice(0, 60);
            const date = String(args?.date || new Date().toISOString().split('T')[0]).slice(0, 16);
            const paymentMethod = ['UPI', 'CARD', 'CASH', 'SCAN_RECEIPT', 'INVOICE', 'PAYPAL'].includes(
              String(args?.paymentMethod || '').toUpperCase()
            )
              ? (String(args.paymentMethod).toUpperCase() as any)
              : 'CARD';
            acts.addTransaction({
              merchant,
              amount,
              category,
              date,
              isRecurring: Boolean(args?.isRecurring),
              paymentMethod,
              notes: args?.notes ? String(args.notes).slice(0, 300) : undefined,
            });
            if (args?.openView === true) {
              acts.onNavigateWindow('expenses');
              setIsExpanded(false);
            }
            return { ok: true, merchant, amount, category, date, currencySymbol: s.currencySymbol };
          }

          case 'update_transaction': {
            const needle = String(args?.idOrMerchant || args?.id || args?.merchant || '').toLowerCase();
            const target =
              s.transactions.find((t) => t.id === args?.id) ||
              s.transactions.find((t) => t.merchant.toLowerCase().includes(needle));
            if (!target) {
              return { ok: false, error: 'Could not find a matching transaction.' };
            }
            const updates: Record<string, any> = {};
            const nextMerchant =
              args?.newMerchant ||
              (args?.idOrMerchant &&
              args?.merchant &&
              args.merchant.toLowerCase() !== String(args.idOrMerchant).toLowerCase()
                ? args.merchant
                : undefined);
            if (nextMerchant) updates.merchant = String(nextMerchant);
            if (args?.amount !== undefined && Number.isFinite(Number(args.amount))) {
              updates.amount = Math.max(0, Number(args.amount));
            }
            if (args?.category) updates.category = String(args.category);
            if (args?.date) updates.date = String(args.date);
            if (args?.notes !== undefined) updates.notes = String(args.notes);
            acts.updateTransaction(target.id, updates);
            if (args?.openView === true) {
              acts.onNavigateWindow('expenses');
              setIsExpanded(false);
            }
            return { ok: true, id: target.id, merchant: updates.merchant || target.merchant, updates };
          }

          case 'create_invoice': {
            const clientName = String(args?.clientName || 'Client').trim().slice(0, 140);
            const itemDesc = String(args?.itemDescription || args?.description || 'Consulting Services').trim();
            const unitAmount = Number(args?.amount) || 500;
            const itemQty = Math.max(1, Number(args?.quantity) || 1);
            const itemTax = Number(args?.taxRate ?? args?.taxPercent) || 0;
            const rawItems =
              Array.isArray(args?.items) && args.items.length > 0
                ? args.items
                : [{ description: itemDesc, quantity: itemQty, unitPrice: unitAmount, taxPercent: itemTax }];
            const items = rawItems.slice(0, 20).map((it: any, idx: number) => {
              const quantity = Math.max(1, Number(it?.quantity) || 1);
              const unitPrice = Math.max(0, Number(it?.unitPrice ?? it?.price) || 0);
              const taxPercent = Math.max(0, Math.min(50, Number(it?.taxPercent ?? it?.taxRate) || 0));
              const gross = quantity * unitPrice;
              const total = Math.round((gross + gross * (taxPercent / 100)) * 100) / 100;
              return {
                id: `item-${Date.now()}-${idx}`,
                description: String(it?.description || 'Service Item').slice(0, 240),
                quantity,
                unitPrice,
                discountPercent: 0,
                taxPercent,
                total,
              };
            });
            const totals = computeInvoiceTotals(items);
            const today = new Date().toISOString().split('T')[0];
            const dueDays = Math.max(1, Math.min(180, Number(args?.dueDays) || 14));
            const due = String(
              args?.dueDate || new Date(Date.now() + dueDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
            );
            const validIndustries = ['RETAIL', 'TECH', 'DINING', 'HEALTHCARE', 'SERVICES'];
            const ind = validIndustries.includes(String(args?.industry || '').toUpperCase())
              ? (String(args.industry).toUpperCase() as any)
              : 'SERVICES';
            const created = acts.addInvoice({
              invoiceNumber: `INV-${generateSecureDigits(10000, 99999)}`,
              date: today,
              dueDate: due,
              senderName: 'Workspace Billing',
              clientName,
              clientEmail: args?.clientEmail ? String(args.clientEmail).slice(0, 120) : undefined,
              industry: ind,
              templateStyle: 'swiss',
              paperFormat: 'a4',
              items,
              subtotal: totals.subtotal,
              taxTotal: totals.taxTotal,
              discountTotal: totals.discountTotal,
              grandTotal: totals.grandTotal,
              currency: s.currencySymbol,
              notes: args?.notes ? String(args.notes).slice(0, 300) : undefined,
            });
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind: 'invoice',
              status: 'ready',
              title: `Invoice #${created.invoiceNumber}`,
              stepLabel: `Issued for ${created.clientName}`,
              fields: {
                Client: created.clientName,
                Item: itemDesc.slice(0, 40),
                Total: `${created.currency}${created.grandTotal.toFixed(2)}`,
                Due: due,
              },
              targetView: 'invoices',
            });
            if (args?.openView === true) {
              acts.onNavigateWindow('invoices');
              setIsExpanded(false);
            }
            return {
              ok: true,
              invoiceId: created.id,
              invoiceNumber: created.invoiceNumber,
              clientName: created.clientName,
              grandTotal: created.grandTotal,
              currency: created.currency,
            };
          }

          case 'mark_invoice_paid': {
            const needle = String(args?.invoiceIdOrClient || args?.invoiceId || '').toLowerCase();
            const target =
              s.invoices.find(
                (inv) =>
                  inv.id === args?.invoiceIdOrClient ||
                  inv.invoiceNumber.toLowerCase() === needle
              ) ||
              s.invoices.find(
                (inv) => inv.paymentStatus !== 'paid' && inv.clientName.toLowerCase().includes(needle)
              ) ||
              s.invoices.find((inv) => inv.clientName.toLowerCase().includes(needle));
            if (!target) {
              return { ok: false, error: 'Matching invoice not found.' };
            }
            acts.markInvoicePaid(target.id, String(args?.paymentMethod || 'PAYPAL'));
            if (args?.openView === true) {
              acts.onNavigateWindow('invoices');
              setIsExpanded(false);
            }
            return {
              ok: true,
              invoiceNumber: target.invoiceNumber,
              clientName: target.clientName,
              grandTotal: target.grandTotal,
            };
          }

          case 'update_stock_holding': {
            const symbol = String(args?.symbol || '').toUpperCase().trim().slice(0, 20);
            if (!symbol) return { ok: false, error: 'Ticker symbol is required.' };
            const shares = Math.max(0.0001, Number(args?.shares) || 1);
            const avgPrice = Math.max(0, Number(args?.avgPrice ?? args?.currentPrice) || 0);
            const currentPrice = Math.max(0, Number(args?.currentPrice ?? args?.avgPrice) || avgPrice);
            const existing = [...(s.stockPortfolio?.holdings || [])];
            const idx = existing.findIndex((h) => h.symbol.toUpperCase() === symbol);
            const nextHolding: StockHolding = {
              id: existing[idx]?.id || `hold_${symbol.toLowerCase()}_${Date.now()}`,
              symbol,
              name: String(args?.name || existing[idx]?.name || symbol).slice(0, 80),
              shares,
              avgPrice: avgPrice || existing[idx]?.avgPrice || currentPrice,
              currentPrice: currentPrice || existing[idx]?.currentPrice || avgPrice,
            };
            if (idx >= 0) existing[idx] = nextHolding;
            else existing.push(nextHolding);

            const totalValue = existing.reduce(
              (sum, h) => sum + (Number(h.currentPrice) || Number(h.avgPrice) || 0) * (Number(h.shares) || 0),
              0
            );
            const totalInvested = existing.reduce(
              (sum, h) => sum + (Number(h.avgPrice) || 0) * (Number(h.shares) || 0),
              0
            );
            await acts.updateStockPortfolio({
              ...s.stockPortfolio,
              holdings: existing,
              totalValue: Math.round(totalValue * 100) / 100,
              totalInvested: Math.round(totalInvested * 100) / 100,
              updatedAt: new Date().toISOString(),
            });
            if (args?.openView === true) {
              acts.onNavigateWindow('markets');
              setIsExpanded(false);
            }
            return { ok: true, symbol, shares, totalPortfolioValue: Math.round(totalValue * 100) / 100 };
          }

          case 'manage_watchlist': {
            const symbol = String(args?.symbol || '').toUpperCase().trim().slice(0, 20);
            if (!symbol) return { ok: false, error: 'Ticker symbol required.' };
            if (String(args?.action || '').toLowerCase() === 'remove') {
              acts.removeFromWatchlist(symbol);
              if (args?.openView === true) {
                acts.onNavigateWindow('markets');
                setIsExpanded(false);
              }
              return { ok: true, action: 'removed', symbol };
            }
            acts.addToWatchlist(symbol);
            if (args?.openView === true) {
              acts.onNavigateWindow('markets');
              setIsExpanded(false);
            }
            return { ok: true, action: 'added', symbol };
          }

          case 'create_vision_mindmap': {
            const topic = String(args?.topic || 'Financial Strategy').trim();
            const payload = { id: generateSecureId('vv_', 6), action: 'mindmap', topic };
            (window as any).__liddyPendingVoiceVisionCommand = payload;
            if (args?.openView === true) {
              acts.onNavigateWindow('vision');
              setIsExpanded(false);
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('liddy:voice-vision-command', { detail: payload }));
              }, 140);
              return { ok: true, triggered: 'mindmap', topic, openedView: true };
            }
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind: 'mindmap',
              status: 'generating',
              title: 'Strategy Mind Map',
              stepLabel: `Mapping "${topic.slice(0, 32)}"...`,
              fields: { Topic: topic.slice(0, 50) },
              targetView: 'vision',
            });
            const resp = await fetch('/api/gemini/vision-mindmap', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ topic }),
            });
            const data = await resp.json().catch(() => null);
            const nodeCount = Array.isArray(data?.nodes) ? data.nodes.length : 0;
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind: 'mindmap',
              status: 'ready',
              title: String(data?.title || topic).slice(0, 56),
              stepLabel: `Prepared ${nodeCount || 6} visual nodes`,
              fields: { Topic: topic.slice(0, 44), Nodes: String(nodeCount || 6) },
              targetView: 'vision',
            });
            return { ok: true, triggered: 'mindmap', topic, title: data?.title || topic, nodeCount };
          }

          case 'create_vision_slides': {
            const topic = String(args?.topic || 'Financial Overview').trim();
            const slideCount = Math.max(4, Math.min(15, Number(args?.slideCount) || 6));
            const theme = args?.theme ? String(args.theme) : 'midnight';
            const audience = args?.audience ? String(args.audience) : 'Executive';
            const payload = { id: generateSecureId('vv_', 6), action: 'slides', topic, slideCount, theme };
            (window as any).__liddyPendingVoiceVisionCommand = payload;
            if (args?.openView === true) {
              acts.onNavigateWindow('vision');
              setIsExpanded(false);
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('liddy:voice-vision-command', { detail: payload }));
              }, 140);
              return { ok: true, triggered: 'slides', topic, slideCount, theme, openedView: true };
            }
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind: 'slides',
              status: 'generating',
              title: 'Presentation Slide Deck',
              stepLabel: `Building ${slideCount} ${theme} slides...`,
              fields: { Topic: topic.slice(0, 44), Slides: String(slideCount), Theme: theme, Audience: audience },
              targetView: 'vision',
            });
            const resp = await fetch('/api/gemini/vision-slides', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ topic, slideCount, theme, audience }),
            });
            const data = await resp.json().catch(() => null);
            const createdCount = Array.isArray(data?.slides) ? data.slides.length : slideCount;
            setLiveDraft({
              id: ++draftSeqRef.current,
              kind: 'slides',
              status: 'ready',
              title: String(data?.title || topic).slice(0, 56),
              stepLabel: `${createdCount} slides ready in Vision Studio`,
              fields: { Slides: String(createdCount), Theme: theme, Audience: audience },
              targetView: 'vision',
            });
            return { ok: true, triggered: 'slides', topic, title: data?.title || topic, slideCount: createdCount, theme };
          }

          case 'scroll_screen': {
            const res = await scrollScreenAutonomous(
              {
                direction: args?.direction,
                amount: args?.amount,
                pixels: typeof args?.pixels === 'number' ? args.pixels : undefined,
                targetText: args?.targetText ? String(args.targetText) : undefined,
              },
              triggerSpotlight
            );
            recordActionStep(res.detail);
            return res;
          }

          case 'inspect_screen': {
            const summary = inspectVisibleScreen();
            return {
              ok: true,
              activeWindow: s.activeWindow,
              ...summary,
            };
          }

          case 'click_ui_element': {
            const query = String(args?.label || args?.target || '').trim();
            const res = await clickElementAutonomous(query, triggerSpotlight);
            if (res.ok && res.clickedLabel) {
              recordActionStep(`Clicked ${res.clickedLabel}`);
            }
            return res;
          }

          case 'fill_form_field': {
            const field = String(args?.field || args?.label || '').trim();
            const val = String(args?.value ?? '');
            const submit = Boolean(args?.submit);
            const res = await fillFieldAutonomous(field, val, triggerSpotlight, submit);
            if (res.ok && res.fieldLabel) {
              recordActionStep(`Filled ${res.fieldLabel}`);
            }
            return res;
          }

          case 'close_modal': {
            const res = await closeActiveModalAutonomous(triggerSpotlight);
            recordActionStep(res.detail);
            return res;
          }

          case 'download_content_in_format': {
            const rawFormat = String(args?.format || 'pdf').toLowerCase().trim();
            const format: ExportFormat =
              detectRequestedExportFormat(rawFormat) ||
              (['pdf', 'docx', 'md', 'xlsx', 'csv', 'json', 'png', 'jpg', 'svg', 'pptx', 'html'].includes(rawFormat)
                ? (rawFormat as ExportFormat)
                : 'pdf');
            const target = String(args?.target || args?.contentType || 'auto').toLowerCase().trim();

            // 1. Expenses / Transactions ledger
            if (target.includes('expense') || target.includes('transaction') || target.includes('ledger') || (target === 'auto' && s.activeWindow === 'expenses')) {
              exportTransactionsInFormat(s.transactions, s.currencySymbol, format, 'Workspace Expense Ledger');
              const mainEl = document.querySelector<HTMLElement>('main');
              triggerSpotlight(`Exported Ledger (${format.toUpperCase()})`, 'export', mainEl);
              recordActionStep(`Downloaded Ledger.${format}`);
              return { ok: true, exported: 'ledger', format, rowCount: s.transactions.length };
            }

            // 2. Invoice export
            if (target.includes('invoice') || target.includes('bill') || (target === 'auto' && s.activeWindow === 'invoices')) {
              const needle = String(args?.invoiceIdOrClient || '').toLowerCase().trim();
              const matched =
                (needle &&
                  s.invoices.find(
                    (inv) =>
                      inv.invoiceNumber.toLowerCase().includes(needle) ||
                      inv.clientName.toLowerCase().includes(needle)
                  )) ||
                s.invoices[0];
              if (!matched) {
                return { ok: false, error: 'No invoice available to export yet. Create an invoice first.' };
              }
              exportInvoiceInFormat(matched, format);
              triggerSpotlight(`Exported Invoice #${matched.invoiceNumber} (${format.toUpperCase()})`, 'export', null);
              recordActionStep(`Downloaded Invoice #${matched.invoiceNumber}.${format}`);
              return { ok: true, exported: 'invoice', invoiceNumber: matched.invoiceNumber, format };
            }

            // 3. Charts / SVG visuals currently visible on screen
            if (
              (target.includes('chart') || target.includes('graph') || target.includes('visual')) &&
              (format === 'png' || format === 'jpg' || format === 'svg')
            ) {
              const svgEl =
                document.querySelector<SVGSVGElement>('[data-chart-card] svg.recharts-surface') ||
                document.querySelector<SVGSVGElement>('svg.recharts-surface');
              if (svgEl) {
                await exportSvgElementAsFormat(svgEl, 'financial-chart', format);
                triggerSpotlight(`Saved Chart as ${format.toUpperCase()}`, 'export', svgEl.closest('div') as HTMLElement);
                recordActionStep(`Saved Chart.${format}`);
                return { ok: true, exported: 'chart', format };
              }
            }

            // 4. Delegate to active Studio (Vision Studio slides/mindmap/image or AI Agent latest report/dashboard)
            const handledPromise = new Promise<{ handled: boolean; detail?: string }>((resolve) => {
              let settled = false;
              const eventPayload = {
                target,
                format,
                onDone: (detail: string) => {
                  if (!settled) {
                    settled = true;
                    resolve({ handled: true, detail });
                  }
                },
              };
              window.dispatchEvent(new CustomEvent('liddy:voice-export-active', { detail: eventPayload }));
              window.setTimeout(() => {
                if (!settled) {
                  settled = true;
                  resolve({ handled: false });
                }
              }, 420);
            });
            const delegated = await handledPromise;
            if (delegated.handled) {
              triggerSpotlight(`Exported ${format.toUpperCase()}`, 'export', null);
              recordActionStep(delegated.detail || `Exported ${format.toUpperCase()}`);
              return { ok: true, exported: target, format, detail: delegated.detail };
            }

            // 5. Fallback executive summary report from live workspace ledger
            const totalSpend = s.transactions.reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
            const byCategory: Record<string, number> = {};
            s.transactions.forEach((t) => {
              const k = t.category || 'Operating';
              byCategory[k] = (byCategory[k] || 0) + (Number(t.amount) || 0);
            });
            const catRows = Object.entries(byCategory)
              .sort((a, b) => b[1] - a[1])
              .map(([cat, amt]) => [cat, `${s.currencySymbol}${amt.toFixed(2)}`]);
            exportReportInFormat(
              {
                filename: `financial-summary.${format}`,
                title: 'Executive Financial Summary',
                subtitle: `${s.transactions.length} Transactions & ${s.invoices.length} Invoices`,
                generatedAt: new Date().toLocaleDateString(),
                currencySymbol: s.currencySymbol,
                kpis: [
                  { label: 'Total Spend', value: `${s.currencySymbol}${totalSpend.toFixed(2)}` },
                  { label: 'Transactions', value: String(s.transactions.length) },
                  { label: 'Invoices', value: String(s.invoices.length) },
                  { label: 'Portfolio', value: `${s.currencySymbol}${(s.stockPortfolio?.totalValue || 0).toFixed(2)}` },
                ],
                charts: [
                  {
                    id: 'voice-summary-chart',
                    title: 'Spend by Category',
                    chartType: 'bar',
                    currencySymbol: s.currencySymbol,
                    data: Object.entries(byCategory)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 6)
                      .map(([label, value]) => ({ label, value })),
                  },
                ],
                sections: [
                  {
                    heading: 'Category Breakdown',
                    table: { headers: ['Category', 'Total Spend'], rows: catRows },
                  },
                ],
              },
              format
            );
            triggerSpotlight(`Exported Report (${format.toUpperCase()})`, 'export', null);
            recordActionStep(`Downloaded Financial Summary.${format}`);
            return { ok: true, exported: 'workspace_summary', format };
          }

          case 'generate_and_export_content': {
            const contentType = String(args?.contentType || 'report').toLowerCase().trim();
            const topic = String(args?.topic || args?.prompt || 'Executive Financial Overview').trim();
            const rawFormat = String(args?.format || '').toLowerCase().trim();
            const format: ExportFormat =
              detectRequestedExportFormat(rawFormat || topic) ||
              (contentType === 'slides'
                ? 'pptx'
                : contentType === 'mindmap'
                ? 'svg'
                : contentType === 'image'
                ? 'png'
                : contentType === 'dashboard'
                ? 'html'
                : contentType === 'table' || contentType === 'ledger'
                ? 'xlsx'
                : 'pdf');

            if (contentType === 'slides') {
              const slideCount = Math.max(4, Math.min(12, Number(args?.slideCount) || 6));
              const theme = String(args?.theme || 'midnight');
              acts.onNavigateWindow('vision');
              const payload = { id: generateSecureId('vv_', 6), action: 'slides', topic, slideCount, theme, exportFormat: format };
              (window as any).__liddyPendingVoiceVisionCommand = payload;
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('liddy:voice-vision-command', { detail: payload }));
              }, 160);
              const resp = await fetch('/api/gemini/vision-slides', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ topic, slideCount, theme, audience: args?.audience || 'Executive' }),
              });
              const data = await resp.json().catch(() => null);
              if (resp.ok && Array.isArray(data?.slides) && data.slides.length > 0) {
                await exportSlidesInFormat(data.slides, data.title || topic, format);
                triggerSpotlight(`Exported Deck (${format.toUpperCase()})`, 'export', null);
                recordActionStep(`Created & Downloaded ${format.toUpperCase()} Deck`);
                return { ok: true, contentType: 'slides', slideCount: data.slides.length, format, downloaded: true };
              }
              return { ok: true, contentType: 'slides', dispatchedToVision: true, format };
            }

            if (contentType === 'mindmap' || contentType === 'image') {
              acts.onNavigateWindow('vision');
              const payload = {
                id: generateSecureId('vv_', 6),
                action: contentType,
                topic,
                exportFormat: format,
              };
              (window as any).__liddyPendingVoiceVisionCommand = payload;
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('liddy:voice-vision-command', { detail: payload }));
              }, 180);
              triggerSpotlight(`Opening Vision Studio (${contentType})`, 'navigate', null);
              recordActionStep(`Generating ${contentType} (${format.toUpperCase()})`);
              return { ok: true, contentType, dispatchedToVision: true, format };
            }

            // Default: AI Agent Report / Visual Dashboard / Table Export — open AI Agent live & auto-download in exact format!
            const agentPrompt = `${topic}. Please produce high-craft executive analysis with KPIs, visual charts, and structured tables ready for ${format.toUpperCase()} download.`;
            const payload = {
              id: generateSecureId('va_', 6),
              prompt: agentPrompt,
              mode: 'agent',
              autoExportFormat: format,
            };
            (window as any).__liddyPendingVoiceAgentCommand = payload;
            acts.onNavigateWindow('agent');
            window.setTimeout(() => {
              window.dispatchEvent(new CustomEvent('liddy:voice-agent-command', { detail: payload }));
            }, 180);
            triggerSpotlight(`Generating ${contentType} (${format.toUpperCase()})`, 'export', null);
            recordActionStep(`Generating ${contentType} as ${format.toUpperCase()}`);
            return { ok: true, contentType, format, dispatchedToAgent: true };
          }

          case 'request_delete_confirmation':
          case 'request_sensitive_confirmation': {
            const targetTypeRaw = String(args?.targetType || args?.actionType || 'transaction').toLowerCase();
            const targetType = (
              ['transaction', 'invoice', 'holding', 'all_transactions', 'send_email', 'initiate_payment'].includes(
                targetTypeRaw
              )
                ? targetTypeRaw
                : targetTypeRaw.includes('email')
                ? 'send_email'
                : targetTypeRaw.includes('pay')
                ? 'initiate_payment'
                : 'transaction'
            ) as PendingDeleteConfirmation['targetType'];
            const conf: PendingDeleteConfirmation = {
              callId,
              targetType,
              targetId: args?.targetId ? String(args.targetId) : undefined,
              label: String(args?.label || args?.targetId || targetType).slice(0, 110),
              reason: args?.reason ? String(args.reason).slice(0, 160) : undefined,
              payload: typeof args?.payload === 'object' && args.payload ? args.payload : undefined,
            };
            setPendingConfirmation(conf);
            orbPhaseRef.current = 'confirming';
            setOrbPhase('confirming');
            triggerSpotlight(`Confirm: ${conf.label.slice(0, 28)}`, 'confirm', null);
            return {
              status: 'awaiting_confirmation',
              message: `Ask the user verbally to confirm "${conf.label}" and call confirm_sensitive_action once they answer yes or no.`,
            };
          }

          case 'confirm_pending_delete':
          case 'confirm_sensitive_action': {
            const conf = stateRef.current.pendingConfirmation;
            const confirmed = Boolean(args?.confirmed);
            setPendingConfirmation(null);
            if (!conf) {
              return { status: 'no_pending_confirmation' };
            }
            if (!confirmed) {
              orbPhaseRef.current = 'listening';
              setOrbPhase('listening');
              recordActionStep(`Cancelled ${conf.label.slice(0, 28)}`);
              return { status: 'cancelled', label: conf.label };
            }
            const result = executeDestructiveDeletion(conf);
            orbPhaseRef.current = 'listening';
            setOrbPhase('listening');
            recordActionStep(`Confirmed ${conf.label.slice(0, 28)}`);
            return result;
          }

          case 'exit_voice_mode': {
            if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
            exitTimerRef.current = window.setTimeout(() => {
              closeVoiceMode();
            }, 1100);
            return { ok: true, closing: true };
          }

          default:
            return { ok: false, error: `Unknown client tool: ${name}` };
        }
      } finally {
        activeToolCountRef.current = Math.max(0, activeToolCountRef.current - 1);
        window.setTimeout(() => {
          if (activeToolCountRef.current === 0) {
            setActiveActionLabel(null);
          }
        }, 1200);
      }
    },
    [closeVoiceMode, executeDestructiveDeletion, recordActionStep, triggerSpotlight]
  );

  const resolvePendingConfirmation = useCallback(
    (confirmed: boolean) => {
      const conf = stateRef.current.pendingConfirmation;
      if (!conf) return;
      setPendingConfirmation(null);
      if (confirmed) {
        executeDestructiveDeletion(conf);
      }
      setOrbPhase('listening');
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              text: confirmed
                ? `[User confirmed deletion via interface button for "${conf.label}". Inform briefly that it is deleted.]`
                : `[User cancelled deletion via interface button for "${conf.label}". Confirm it was kept untouched.]`,
            })
          );
        } catch {}
      }
    },
    [executeDestructiveDeletion]
  );

  const decodeAudioData = async (
    data: Uint8Array,
    ctx: AudioContext,
    sampleRate: number,
    numChannels: number
  ): Promise<AudioBuffer> => {
    const dataInt16 = new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2));
    const frameCount = Math.floor(dataInt16.length / numChannels);
    const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);
    for (let channel = 0; channel < numChannels; channel++) {
      const channelData = buffer.getChannelData(channel);
      for (let i = 0; i < frameCount; i++) {
        channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
      }
    }
    return buffer;
  };

  const acquireMicrophoneStream = async (): Promise<MediaStream> => {
    if (!navigator?.mediaDevices?.getUserMedia) {
      throw new Error('UNSUPPORTED_MEDIA');
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    }
  };

  const handleAudioSamplesFrame = useCallback((rawSamples: Float32Array, nativeRate: number, runId: number) => {
    if (sessionRunIdRef.current !== runId) return;
    if (isMutedRef.current) {
      micVolumeRef.current = 0;
      return;
    }
    const rms = calculateRmsVolume(rawSamples);
    const now = performance.now();
    if (now - lastVolumeUpdateRef.current > 40) {
      lastVolumeUpdateRef.current = now;
      micVolumeRef.current = rms;
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      const downsampled = resampleTo16kHz(rawSamples, nativeRate);
      const audioBase64 = floatTo16BitPcmBase64(downsampled);
      try {
        wsRef.current.send(JSON.stringify({ audio: audioBase64 }));
      } catch {}
    }
  }, []);

  const connect = useCallback(async () => {
    const runId = ++sessionRunIdRef.current;

    cleanupAudioGraph();
    isModelThinkingRef.current = false;
    activeToolCountRef.current = 0;
    toolHoldUntilRef.current = 0;
    volumeRef.current = 0;
    setIsConnecting(true);
    setIsConnected(false);
    setIsMuted(false);
    isMutedRef.current = false;
    setPermissionDenied(false);
    setPermissionNotice(null);
    orbPhaseRef.current = 'listening';
    setOrbPhase('listening');
    setPendingConfirmation(null);

    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
        audioContextRef.current = new AudioContextClass();
        outputNodeRef.current = audioContextRef.current.createGain();
        const analyser = audioContextRef.current.createAnalyser();
        analyser.fftSize = 256;
        outputAnalyserRef.current = analyser;
        outputTimeDataRef.current = new Float32Array(analyser.fftSize);
        outputNodeRef.current.connect(analyser);
        analyser.connect(audioContextRef.current.destination);
      }
      if (audioContextRef.current.state === 'suspended') {
        await audioContextRef.current.resume().catch(() => {});
      }

      const inputCtx = new AudioContextClass();
      inputAudioContextRef.current = inputCtx;
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume().catch(() => {});
      }

      const stream = await acquireMicrophoneStream();
      if (sessionRunIdRef.current !== runId) {
        stopMediaTracks(stream);
        if (inputAudioContextRef.current === inputCtx) {
          inputAudioContextRef.current = null;
        }
        safeCloseAudioContext(inputCtx);
        return;
      }

      mediaStreamRef.current = stream;

      const micLabel = stream.getAudioTracks()[0]?.label || 'default-mic';
      console.log(`[VoiceOrchestrator][SESSION] Microphone acquired (${micLabel}, inputRate=${inputCtx.sampleRate}Hz)`);

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/live?mode=autonomous`;
      console.log(`[VoiceOrchestrator][SESSION] Connecting WS -> ${wsUrl}`);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = async () => {
        if (sessionRunIdRef.current !== runId) {
          ws.close();
          return;
        }

        console.log('[VoiceOrchestrator][SESSION] WebSocket open; syncing workspace snapshot');
        setIsConnecting(false);
        setIsConnected(true);
        sendContextSnapshot();
        logAnalyticsEvent('voice_session', stateRef.current.activeWindow, 'autonomous_voice');

        const nativeRate = inputCtx.sampleRate || 48000;
        const source = inputCtx.createMediaStreamSource(stream);
        inputSourceRef.current = source;

        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;
        silentGainRef.current = silentGain;

        let workletAttached = false;
        if (typeof inputCtx.audioWorklet?.addModule === 'function' && typeof AudioWorkletNode !== 'undefined') {
          try {
            const workletCode = `
              class LiddyCaptureProcessor extends AudioWorkletProcessor {
                process(inputs) {
                  const ch = inputs[0]?.[0];
                  if (ch && ch.length) {
                    this.port.postMessage(new Float32Array(ch));
                  }
                  return true;
                }
              }
              registerProcessor('liddy-capture-processor', LiddyCaptureProcessor);
            `;
            const blobUrl = URL.createObjectURL(new Blob([workletCode], { type: 'application/javascript' }));
            workletBlobUrlRef.current = blobUrl;
            await inputCtx.audioWorklet.addModule(blobUrl);
            if (sessionRunIdRef.current !== runId) return;

            const workletNode = new AudioWorkletNode(inputCtx, 'liddy-capture-processor');
            workletNodeRef.current = workletNode;
            workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
              handleAudioSamplesFrame(ev.data, nativeRate, runId);
            };
            source.connect(workletNode);
            workletNode.connect(silentGain);
            silentGain.connect(inputCtx.destination);
            workletAttached = true;
          } catch {
            workletAttached = false;
          }
        }

        if (!workletAttached) {
          try {
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            processor.onaudioprocess = (e) => {
              handleAudioSamplesFrame(e.inputBuffer.getChannelData(0), nativeRate, runId);
            };
            source.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(inputCtx.destination);
          } catch {}
        }
      };

      const speakFallbackText = (rawText: string, localRunId: number) => {
        if (sessionRunIdRef.current !== localRunId) return;
        const clean = String(rawText || '')
          .replace(/[#*_`~>]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 320);
        if (!clean) return;
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          orbPhaseRef.current = 'listening';
          setOrbPhase('listening');
          return;
        }
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(clean);
          utter.rate = 1.04;
          utter.pitch = 1.0;
          utter.onstart = () => {
            if (sessionRunIdRef.current !== localRunId) return;
            orbPhaseRef.current = 'speaking';
            setOrbPhase('speaking');
            if (fallbackSpeakIntervalRef.current !== null) {
              window.clearInterval(fallbackSpeakIntervalRef.current);
            }
            fallbackSpeakIntervalRef.current = window.setInterval(() => {
              volumeRef.current = 0.25 + Math.random() * 0.4;
            }, 90);
          };
          const doneSpeaking = () => {
            if (fallbackSpeakIntervalRef.current !== null) {
              window.clearInterval(fallbackSpeakIntervalRef.current);
              fallbackSpeakIntervalRef.current = null;
            }
            volumeRef.current = 0;
            if (sessionRunIdRef.current === localRunId) {
              orbPhaseRef.current = 'listening';
              setOrbPhase('listening');
            }
          };
          utter.onend = doneSpeaking;
          utter.onerror = doneSpeaking;
          window.speechSynthesis.speak(utter);
        } catch {
          orbPhaseRef.current = 'listening';
          setOrbPhase('listening');
        }
      };

      const startSmartFallback = (localRunId: number, reason?: string) => {
        if (sessionRunIdRef.current !== localRunId || fallbackActiveRef.current) return;
        const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SR) {
          pushDebugEvent('error', reason || 'Voice stream unavailable on this browser', 'error');
          setIsConnecting(false);
          setIsConnected(false);
          return;
        }
        fallbackActiveRef.current = true;
        if (liveOpenTimerRef.current !== null) {
          window.clearTimeout(liveOpenTimerRef.current);
          liveOpenTimerRef.current = null;
        }
        setIsConnecting(false);
        setIsConnected(true);
        orbPhaseRef.current = 'listening';
        setOrbPhase('listening');
        pushDebugEvent('session', 'Voice Ready (Smart Mode)', 'info', reason);

        const rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = navigator.language || 'en-US';
        speechRecRef.current = rec;

        rec.onresult = async (ev: any) => {
          if (sessionRunIdRef.current !== localRunId || isMutedRef.current || fallbackBusyRef.current) return;
          let finalText = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            if (ev.results[i].isFinal) {
              finalText += ev.results[i][0]?.transcript || '';
            }
          }
          const cleaned = finalText.trim();
          if (!cleaned) return;
          pushDebugEvent('keyword', `Heard: "${cleaned}"`, 'action');

          if (/\b(stop|exit|close voice|turn off voice|goodbye)\b/i.test(cleaned)) {
            closeVoiceMode();
            return;
          }

          const navMatch = cleaned.match(/\b(open|show|go to|switch to)\s+(home|overview|dashboard|expenses?|invoices?|bills?|scanner|scan|markets?|stocks?|ai agent|agent|vision(?:\s+studio)?|pricing|settings|profile)\b/i);
          if (navMatch) {
            const target = mapViewAlias(navMatch[2]);
            actionsRef.current.onNavigateWindow(target);
            setIsExpanded(false);
            if (getActiveScrollLockCount() === 0) {
              forceResetBodyScrollLock();
            }
            speakFallbackText(`Opening ${WINDOW_LABELS[target] || target}.`, localRunId);
            return;
          }

          fallbackBusyRef.current = true;
          orbPhaseRef.current = 'thinking';
          setOrbPhase('thinking');
          try {
            const reply = await queryFinanceAgent(
              cleaned,
              'chat',
              null,
              [],
              {
                currencySymbol: stateRef.current.currencySymbol || '$',
                transactions: (stateRef.current.transactions || []).slice(0, 40),
                invoices: (stateRef.current.invoices || []).slice(0, 20),
                watchlist: stateRef.current.watchlist || [],
                stockPortfolio: stateRef.current.stockPortfolio,
                goalsCount: (stateRef.current.goals || []).length,
              }
            );
            const answer = String(reply?.text || 'Done. How else can I help?').trim();
            pushDebugEvent('done', answer.slice(0, 64), 'action');
            speakFallbackText(answer, localRunId);
          } catch {
            speakFallbackText('I heard you, but could not reach Liddy AI right now. Please try again.', localRunId);
          } finally {
            fallbackBusyRef.current = false;
          }
        };

        rec.onerror = () => {
          // Keep session alive; onend handles safe restart for non-fatal browser speech errors
        };

        rec.onend = () => {
          if (sessionRunIdRef.current !== localRunId || !fallbackActiveRef.current) return;
          window.setTimeout(() => {
            if (sessionRunIdRef.current === localRunId && fallbackActiveRef.current && speechRecRef.current) {
              try { speechRecRef.current.start(); } catch {}
            }
          }, 260);
        };

        try {
          rec.start();
        } catch {
          fallbackActiveRef.current = false;
          pushDebugEvent('error', 'Allow microphone access to speak with Liddy', 'error');
        }
      };

      liveOpenReceivedRef.current = false;
      if (liveOpenTimerRef.current !== null) {
        window.clearTimeout(liveOpenTimerRef.current);
      }
      liveOpenTimerRef.current = window.setTimeout(() => {
        if (sessionRunIdRef.current === runId && !liveOpenReceivedRef.current && !fallbackActiveRef.current) {
          startSmartFallback(runId, 'Switched to smart fallback');
        }
      }, 4500);

      ws.onmessage = async (event: MessageEvent) => {
        if (sessionRunIdRef.current !== runId) return;
        try {
          const message = JSON.parse(event.data);

          if (message.type === 'fallback_ready') {
            startSmartFallback(runId, String(message.reason || 'Live voice unavailable'));
            return;
          }

          if (message.type === 'audio' && message.audio && audioContextRef.current && outputNodeRef.current) {
            if (audioContextRef.current.state === 'suspended') {
              await audioContextRef.current.resume().catch(() => {});
            }
            const ctx = audioContextRef.current;
            const binaryString = atob(message.audio);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
            const buffer = await decodeAudioData(bytes, ctx, 24000, 1);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(outputNodeRef.current);
            source.addEventListener('ended', () => {
              sourcesRef.current.delete(source);
            });
            source.start(nextStartTimeRef.current);
            nextStartTimeRef.current += buffer.duration;
            sourcesRef.current.add(source);
            return;
          }

          if (message.type === 'status') {
            if (message.status === 'thinking') {
              console.log('[VoiceOrchestrator][THINKING] Model processing command...');
              isModelThinkingRef.current = true;
              if (!stateRef.current.pendingConfirmation && sourcesRef.current.size === 0) {
                orbPhaseRef.current = 'thinking';
                setOrbPhase('thinking');
              }
            } else {
              isModelThinkingRef.current = false;
              if (!stateRef.current.pendingConfirmation && sourcesRef.current.size === 0 && activeToolCountRef.current === 0) {
                orbPhaseRef.current = 'listening';
                setOrbPhase('listening');
              }
            }
            return;
          }

          if (message.type === 'open') {
            liveOpenReceivedRef.current = true;
            if (liveOpenTimerRef.current !== null) {
              window.clearTimeout(liveOpenTimerRef.current);
              liveOpenTimerRef.current = null;
            }
            console.log(
              `[VoiceOrchestrator][SESSION] Upstream Live session open model=${message.model || 'live'} extendedThinking=${Boolean(
                message.extendedThinking
              )}`
            );
            return;
          }

          if (message.type === 'voice_debug') {
            const level = message.level === 'error' ? 'error' : message.level === 'action' ? 'action' : 'info';
            const rawStage = String(message.stage || 'session');
            const text = String(message.message || 'Voice diagnostic update');

            if (rawStage === 'keyword') {
              if (message.finished || message.detectedIntent) {
                pushDebugEvent('keyword', text, message.detectedIntent ? 'action' : 'info', message);
              } else {
                console.log(`[VoiceOrchestrator][KEYWORD:interim] ${text}`);
              }
              return;
            }
            if (rawStage === 'model') {
              console.log(`[VoiceOrchestrator][MODEL] "${text}" (finished=${Boolean(message.finished)})`);
              return;
            }
            if (rawStage === 'model_error' || rawStage === 'cancelled' || level === 'error') {
              pushDebugEvent('error', text, 'error', message);
              return;
            }
            if (rawStage === 'tool_call') {
              console.log(`[VoiceOrchestrator][TOOL_CALL] ${text}`, message);
              return;
            }
            if (rawStage === 'tool_response') {
              pushDebugEvent('done', text, 'action', message);
              return;
            }
            if (rawStage === 'session') {
              pushDebugEvent('session', text, 'info', message);
              return;
            }
            console.log(`[VoiceOrchestrator][SERVER:${rawStage}] ${text}`, message);
            return;
          }

          if (message.type === 'tool_activity' && message.name) {
            const toolName = String(message.name);
            const toolArgs = (message.args || {}) as Record<string, any>;
            toolHoldUntilRef.current = performance.now() + 750;
            if (!stateRef.current.pendingConfirmation) {
              orbPhaseRef.current = 'thinking';
              setOrbPhase('thinking');
            }
            pushDebugEvent('exec', formatToolDebugLabel(toolName, toolArgs), 'action', { toolName, toolArgs });
            return;
          }

          if (message.type === 'tool_call' && message.name) {
            const fnName = String(message.name);
            const fnArgs = (message.args || {}) as Record<string, any>;
            const callId = String(message.id || '');
            const tStart = performance.now();
            toolHoldUntilRef.current = tStart + 750;
            if (!stateRef.current.pendingConfirmation) {
              orbPhaseRef.current = 'thinking';
              setOrbPhase('thinking');
            }
            pushDebugEvent('exec', formatToolDebugLabel(fnName, fnArgs), 'action', { callId, fnName, fnArgs });

            let result: any;
            try {
              result = await executeClientTool(callId, fnName, fnArgs);
              const execMs = Math.round(performance.now() - tStart);
              console.log(`[VoiceOrchestrator][RESULT] Completed ${fnName} (${callId}) in ${execMs}ms:`, result);
              if (result && result.ok === false) {
                pushDebugEvent('error', `${fnName}: ${result.error || 'Failed'}`, 'error', result);
              }
            } catch (toolErr: any) {
              const execMs = Math.round(performance.now() - tStart);
              console.error(`[VoiceOrchestrator][ERROR] Client tool ${fnName} (${callId}) threw after ${execMs}ms:`, toolErr);
              result = { ok: false, error: toolErr?.message || 'Client tool failed.' };
              pushDebugEvent('error', `${fnName}: ${result.error}`, 'error', toolErr);
            }

            if (ws.readyState === WebSocket.OPEN) {
              const payload = {
                type: 'tool_result',
                id: message.id,
                name: message.name,
                result,
              };
              console.log(`[VoiceOrchestrator][RESULT] Sending tool_result (${callId}):`, payload);
              ws.send(JSON.stringify(payload));
            } else {
              console.error(`[VoiceOrchestrator][ERROR] Cannot send tool_result (${callId}): WS state=${ws.readyState}`);
              pushDebugEvent('error', 'WS closed before tool_result', 'error', { readyState: ws.readyState });
            }
            return;
          }

          if (message.type === 'voice_command' && message.action === 'exit') {
            pushDebugEvent('done', 'Exiting Voice Mode', 'info');
            if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
            const waitMs = Math.max(
              250,
              Math.min(
                1800,
                audioContextRef.current
                  ? Math.round((nextStartTimeRef.current - audioContextRef.current.currentTime) * 1000) + 250
                  : 800
              )
            );
            exitTimerRef.current = window.setTimeout(() => {
              closeVoiceMode();
            }, waitMs);
            return;
          }

          if (message.type === 'interrupted') {
            console.log('[VoiceOrchestrator][MODEL] Output interrupted by user audio');
            isModelThinkingRef.current = false;
            sourcesRef.current.forEach((s) => {
              try {
                s.stop();
              } catch {}
            });
            sourcesRef.current.clear();
            nextStartTimeRef.current = 0;
            const fallbackPhase: VoiceOrbPhase = stateRef.current.pendingConfirmation ? 'confirming' : 'listening';
            orbPhaseRef.current = fallbackPhase;
            setOrbPhase(fallbackPhase);
            return;
          }

          if (message.type === 'close' || message.type === 'error') {
            if (!fallbackActiveRef.current) {
              startSmartFallback(runId, String(message.error || 'Voice stream closed'));
            }
          }
        } catch (parseErr: any) {
          console.error('[VoiceOrchestrator][ERROR] Error handling WS message:', parseErr);
        }
      };

      ws.onclose = (ev) => {
        if (sessionRunIdRef.current !== runId) return;
        console.log(`[VoiceOrchestrator][SESSION] WebSocket closed (code=${ev.code}, reason="${ev.reason || ''}")`);
        if (!fallbackActiveRef.current) {
          startSmartFallback(runId, ev.reason || 'Live voice reconnecting via smart mode');
        }
      };

      ws.onerror = (ev) => {
        if (sessionRunIdRef.current !== runId) return;
        console.error('[VoiceOrchestrator][ERROR] WebSocket transport error:', ev);
        if (!fallbackActiveRef.current) {
          startSmartFallback(runId, 'Live voice stream unavailable');
        }
      };
    } catch (connectErr: any) {
      if (sessionRunIdRef.current !== runId) return;
      cleanupAudioGraph();
      setIsConnecting(false);
      setIsConnected(false);
      setPermissionDenied(true);

      const errName = String(connectErr?.name || '');
      const errMsg = String(connectErr?.message || '');
      const isExpectedMicBlock =
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errName === 'SecurityError' ||
        errName === 'NotFoundError' ||
        errName === 'DevicesNotFoundError' ||
        errName === 'NotReadableError' ||
        errMsg === 'UNSUPPORTED_MEDIA' ||
        /denied|permission|not allowed|requested device not found/i.test(errMsg);

      const diagnosis = await diagnoseMediaAccessFailure('microphone', connectErr).catch(() => ({
        isBlocked: true,
        isIframeBlocked: false,
        isUnsupported: false,
        title: 'Microphone Access Needed',
        message: 'Allow microphone access in your browser settings and try Voice Mode again.',
      }));

      if (sessionRunIdRef.current !== runId) return;
      setPermissionNotice(diagnosis);

      if (isExpectedMicBlock) {
        console.warn('[VoiceOrchestrator][SESSION] Microphone access unavailable:', errMsg || errName || 'Permission denied');
        pushDebugEvent('session', diagnosis.title, 'info', diagnosis);
      } else {
        console.error('[VoiceOrchestrator][ERROR] Connect failed:', connectErr);
        pushDebugEvent('error', 'Voice setup failed', 'error', connectErr);
      }
    }
  }, [cleanupAudioGraph, closeVoiceMode, executeClientTool, handleAudioSamplesFrame, logAnalyticsEvent, pushDebugEvent, safeCloseAudioContext, sendContextSnapshot]);

  const openVoiceMode = useCallback(
    (opts?: { expanded?: boolean }) => {
      // Unlock audio playback directly inside the user click gesture
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume().catch(() => {});
      }
      const shouldExpand = opts?.expanded ?? stateRef.current.activeWindow === 'agent';
      setIsExpanded(shouldExpand);
      setIsActive(true);
      if (!isConnected && !isConnecting) {
        void connect();
      }
    },
    [connect, isConnected, isConnecting]
  );

  const expandVoiceMode = useCallback(() => {
    setIsExpanded(true);
  }, []);

  const collapseVoiceMode = useCallback(() => {
    setIsExpanded(false);
    if (getActiveScrollLockCount() === 0) {
      forceResetBodyScrollLock();
    }
  }, []);

  useEffect(() => {
    return () => {
      sessionRunIdRef.current += 1;
      cleanupAudioGraph();
    };
  }, [cleanupAudioGraph]);

  const contextValue = React.useMemo<VoiceContextType>(
    () => ({
      isActive,
      isConnected,
      isConnecting,
      isExpanded,
      isMuted,
      orbPhase,
      volume: 0,
      volumeRef,
      permissionDenied,
      permissionNotice,
      pendingConfirmation,
      debugBadge,
      liveDraft,
      spotlight,
      actionHistory,
      activeActionLabel,
      dismissLiveDraft,
      openDraftTargetView,
      openVoiceMode,
      closeVoiceMode,
      expandVoiceMode,
      collapseVoiceMode,
      toggleMute,
      resolvePendingConfirmation,
    }),
    [
      isActive,
      isConnected,
      isConnecting,
      isExpanded,
      isMuted,
      orbPhase,
      permissionDenied,
      permissionNotice,
      pendingConfirmation,
      debugBadge,
      liveDraft,
      spotlight,
      actionHistory,
      activeActionLabel,
      dismissLiveDraft,
      openDraftTargetView,
      openVoiceMode,
      closeVoiceMode,
      expandVoiceMode,
      collapseVoiceMode,
      toggleMute,
      resolvePendingConfirmation,
    ]
  );

  return (
    <VoiceContext.Provider value={contextValue}>
      {children}

      {/* Small Draggable Aurora Voice Orb + Non-blocking Live Element Spotlight Ring */}
      <VoiceAutonomousHud />
    </VoiceContext.Provider>
  );
};

export const useVoiceOrchestrator = () => {
  const ctx = useContext(VoiceContext);
  if (!ctx) {
    throw new Error('useVoiceOrchestrator must be used within a VoiceProvider');
  }
  return ctx;
};
