import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import LandingPage from './components/LandingPage';
import FullScreenWindowShell from './components/FullScreenWindowShell';

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await loader();
    } catch (firstErr) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        return await loader();
      } catch {
        throw firstErr;
      }
    }
  });
}

const Dashboard = lazyWithRetry(() => import('./components/Dashboard'));
const ChatAssistant = lazyWithRetry(() => import('./components/ChatAssistant'));
const Transactions = lazyWithRetry(() => import('./components/Transactions'));
const GoalVisualizer = lazyWithRetry(() => import('./components/GoalVisualizer'));
const Markets = lazyWithRetry(() => import('./components/Markets'));
const SettingsModal = lazyWithRetry(() => import('./components/SettingsModal'));
const UserProfileModal = lazyWithRetry(() => import('./components/UserProfileModal'));
const PricingWindow = lazyWithRetry(() => import('./components/PricingWindow'));
const AdminAnalyticsPortal = lazyWithRetry(() => import('./components/AdminAnalyticsPortal'));
const Login = lazyWithRetry(() => import('./components/Login'));
const LiveAdvisor = lazyWithRetry(() => import('./components/LiveAdvisor'));
import { LaunchScreen } from './components/LaunchScreen';
import { FinMindProvider, useFinMind } from './context/FinMindContext';
import { VoiceProvider, useVoiceOrchestrator } from './context/VoiceContext';
import { WindowId } from './types';
import {
  parsePathToWindow,
  windowToPath,
  parseRoomCodeFromLocation,
  parseRegionFromPath,
  stripRegionPrefix,
  getWindowRouteMeta,
  syncDocumentSeo,
} from './utils/router';
import {
  acquireBodyScrollLock,
  forceResetBodyScrollLock,
  getActiveScrollLockCount,
} from './utils/scrollLock';
import { safeSessionStorage } from './utils/safeStorage';

interface RootErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  RootErrorBoundaryState
> {
  declare props: { children: React.ReactNode };
  declare setState: (state: Partial<RootErrorBoundaryState>) => void;
  state: RootErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Workspace render boundary caught error:', error, info);
    forceResetBodyScrollLock();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#F6F6F4] dark:bg-[#09090B] text-neutral-900 dark:text-neutral-100 flex items-center justify-center p-6 font-sans">
          <div className="max-w-md w-full rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-white/10 p-8 space-y-5 text-center shadow-xl">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 mx-auto flex items-center justify-center font-mono text-lg font-bold">
              !
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-mono uppercase tracking-[0.16em] text-indigo-600 dark:text-sky-400 font-semibold">
                Workspace Recovery
              </p>
              <h1 className="text-xl font-extrabold tracking-tight">
                View hit a temporary issue
              </h1>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                {this.state.message}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
              >
                Recover View
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 py-2.5 px-4 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold cursor-pointer"
              >
                Reload Tab
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface WorkspaceViewErrorBoundaryProps {
  resetKey: string;
  onReturnHome: () => void;
  children: React.ReactNode;
}

class WorkspaceViewErrorBoundary extends React.Component<
  WorkspaceViewErrorBoundaryProps,
  RootErrorBoundaryState
> {
  declare props: WorkspaceViewErrorBoundaryProps;
  declare setState: (state: Partial<RootErrorBoundaryState>) => void;
  state: RootErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'This workspace view ran into a rendering issue.',
    };
  }

  componentDidUpdate(prevProps: WorkspaceViewErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Workspace view boundary caught error:', error, info);
    forceResetBodyScrollLock();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] w-full flex items-center justify-center p-6 font-sans">
          <div className="max-w-md w-full rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-white/10 p-7 space-y-4 text-center shadow-lg">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 mx-auto flex items-center justify-center font-mono text-base font-bold">
              !
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-indigo-600 dark:text-sky-400 font-semibold">
                Workspace Recovery
              </p>
              <h2 className="text-lg font-extrabold tracking-tight">
                View hit a temporary issue
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                {this.state.message}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
              >
                Retry View
              </button>
              <button
                type="button"
                onClick={this.props.onReturnHome}
                className="flex-1 py-2.5 px-4 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold cursor-pointer"
              >
                Return Home
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const InitialVoiceRouteTrigger: React.FC<{ shouldAutoOpen: boolean }> = ({ shouldAutoOpen }) => {
  const { openVoiceMode } = useVoiceOrchestrator();
  const triggeredRef = React.useRef(false);

  useEffect(() => {
    if (shouldAutoOpen && !triggeredRef.current) {
      triggeredRef.current = true;
      openVoiceMode({ expanded: true });
    }
  }, [shouldAutoOpen, openVoiceMode]);

  return null;
};

const LazyLiveAdvisorGate: React.FC = () => {
  const { isActive, isExpanded } = useVoiceOrchestrator();
  if (!isActive || !isExpanded) return null;
  return (
    <Suspense fallback={null}>
      <LiveAdvisor />
    </Suspense>
  );
};

const AppContent: React.FC = () => {
  const [showLaunchScreen, setShowLaunchScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !Boolean(parseRoomCodeFromLocation(window.location.pathname, window.location.search, window.location.hash));
  });
  const handleLaunchComplete = useCallback(() => {
    setShowLaunchScreen(false);
  }, []);
  const [activeWindow, setActiveWindow] = useState<WindowId>(() =>
    typeof window !== 'undefined'
      ? parsePathToWindow(window.location.pathname, window.location.search, window.location.hash)
      : 'home'
  );
  const [visionRoomCode, setVisionRoomCode] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? parseRoomCodeFromLocation(window.location.pathname, window.location.search, window.location.hash)
      : null
  );
  const [launchVoiceInsideAgent] = useState<boolean>(() =>
    typeof window !== 'undefined' && stripRegionPrefix(window.location.pathname).replace(/\/+$/, '') === '/workspace/voice'
  );

  const {
    isAuthModalOpen,
    authModalReason,
    isGuestLocked,
    openAuthModal,
    closeAuthModal,
    isUpgradeModalOpen,
    upgradeModalReason,
    closeUpgradeModal,
    planTier,
    isAdminUser,
    paymentRegion,
    setPaymentRegion,
    accountAccessStatus,
    accountAccessReason,
    clearAccountAccessNotice,
    logAnalyticsEvent,
  } = useFinMind();

  useEffect(() => {
    (window as any).__liddyAppMounted = true;
    safeSessionStorage.removeItem('liddy_chunk_reload_once');
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const shouldShowUpgradeModal =
    isUpgradeModalOpen &&
    planTier === 'free' &&
    !isAdminUser &&
    !isAuthModalOpen &&
    activeWindow !== 'pricing' &&
    activeWindow !== 'admin';

  useEffect(() => {
    if (!shouldShowUpgradeModal) return;
    return acquireBodyScrollLock();
  }, [shouldShowUpgradeModal]);

  useEffect(() => {
    if (getActiveScrollLockCount() === 0) {
      forceResetBodyScrollLock();
    }
    const rafId = window.requestAnimationFrame(() => {
      if (getActiveScrollLockCount() === 0) {
        forceResetBodyScrollLock();
      }
    });
    syncDocumentSeo(activeWindow, paymentRegion);
    const meta = getWindowRouteMeta(activeWindow, paymentRegion);
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) {
      canonical.setAttribute('href', `${window.location.origin}${meta.path}`);
    }
    logAnalyticsEvent('feature_view', activeWindow);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeWindow, paymentRegion, logAnalyticsEvent]);

  useEffect(() => {
    const onPopState = () => {
      forceResetBodyScrollLock();
      const pathRegion = parseRegionFromPath(window.location.pathname);
      if (pathRegion) {
        setPaymentRegion(pathRegion, false);
      }
      const next = parsePathToWindow(window.location.pathname, window.location.search, window.location.hash);
      setActiveWindow(next);
      setVisionRoomCode(
        next === 'vision'
          ? parseRoomCodeFromLocation(window.location.pathname, window.location.search, window.location.hash)
          : null
      );
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setPaymentRegion]);

  useEffect(() => {
    const cleanupBadElements = () => {
      const badElements = document.querySelectorAll(
        '.goog-te-banner-frame, iframe.skiptranslate, div[class*="VIpgJd"], #goog-gt-tt, .goog-tooltip'
      );
      badElements.forEach((el) => {
        const htmlEl = el as HTMLElement;
        htmlEl.style.display = 'none';
        htmlEl.style.visibility = 'hidden';
      });
    };

    const observer = new MutationObserver(cleanupBadElements);
    observer.observe(document.body, { childList: true, subtree: false });
    cleanupBadElements();
    return () => observer.disconnect();
  }, []);

  const navigateToWindow = useCallback((windowId: WindowId) => {
    forceResetBodyScrollLock();
    const nextPath = windowToPath(windowId, paymentRegion);
    if (window.location.pathname !== nextPath || (windowId !== 'vision' && window.location.search)) {
      window.history.pushState({ windowId, region: paymentRegion }, '', nextPath);
    }
    if (windowId !== 'vision') {
      setVisionRoomCode(null);
    }
    setActiveWindow(windowId);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [paymentRegion]);

  const renderWorkspace = () => {
    switch (activeWindow) {
      case 'overview':
        return <Dashboard onNavigateWindow={navigateToWindow} />;
      case 'expenses':
        return <Transactions key="section-expenses" initialTab="LIST" />;
      case 'invoices':
        return <Transactions key="section-invoices" initialTab="INVOICE" />;
      case 'scanner':
        return <Transactions key="section-scanner" initialTab="INVOICE" initialInvoiceView="SCAN_BILL" />;
      case 'markets':
        return <Markets />;
      case 'agent':
        return (
          <div className="h-[calc(100vh-10rem)] min-h-[560px]">
            <ChatAssistant initialVoiceMode={launchVoiceInsideAgent} />
          </div>
        );
      case 'vision':
        return (
          <GoalVisualizer
            initialRoomCode={visionRoomCode}
            onRoomCodeChange={(code) => {
              setVisionRoomCode(code);
              if (activeWindow === 'vision' && code) {
                const basePath = windowToPath('vision', paymentRegion);
                const targetUrl = `${basePath}?room=${encodeURIComponent(code)}`;
                if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
                  window.history.replaceState({ windowId: 'vision', room: code, region: paymentRegion }, '', targetUrl);
                }
              }
            }}
          />
        );
      case 'pricing':
        return <PricingWindow onNavigateWindow={navigateToWindow} />;
      case 'settings':
        return (
          <SettingsModal
            isOpen={true}
            isFullScreen={true}
            onClose={() => navigateToWindow('overview')}
          />
        );
      case 'profile':
        return (
          <UserProfileModal
            isOpen={true}
            isFullScreen={true}
            onClose={() => navigateToWindow('overview')}
            onNavigateWindow={navigateToWindow}
          />
        );
      default:
        return <Dashboard onNavigateWindow={navigateToWindow} />;
    }
  };

  if (accountAccessStatus === 'blocked') {
    return (
      <div className="min-h-screen w-full bg-[#06070B] text-white flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full rounded-3xl bg-neutral-900 border border-rose-500/30 p-8 space-y-6 text-center shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 mx-auto flex items-center justify-center font-mono text-lg font-bold">
            !
          </div>
          <div className="space-y-2">
            <p className="text-xs font-mono uppercase tracking-[0.18em] text-rose-400 font-semibold">
              Access Restricted
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              Account Blocked
            </h1>
            <p className="text-sm text-neutral-300 leading-relaxed">
              {accountAccessReason || 'Your account has been blocked from using Liddy by the platform administrator.'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                clearAccountAccessNotice();
                openAuthModal('Sign in with another account');
              }}
              className="flex-1 py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
            >
              Use Another Account
            </button>
            <button
              type="button"
              onClick={() => {
                clearAccountAccessNotice();
                navigateToWindow('home');
              }}
              className="flex-1 py-3 px-4 rounded-2xl bg-white/10 hover:bg-white/15 text-neutral-200 text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
            >
              Return Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <VoiceProvider activeWindow={activeWindow} onNavigateWindow={navigateToWindow}>
      <InitialVoiceRouteTrigger shouldAutoOpen={launchVoiceInsideAgent} />
      <div className="min-h-screen w-full bg-[#F6F6F4] dark:bg-[#09090B] text-neutral-900 dark:text-neutral-100 font-sans selection:bg-indigo-600 selection:text-white relative transition-colors duration-200 overflow-x-clip">
        {showLaunchScreen && (
          <LaunchScreen onComplete={handleLaunchComplete} />
        )}

        {activeWindow === 'home' ? (
          <WorkspaceViewErrorBoundary resetKey="home" onReturnHome={() => navigateToWindow('overview')}>
            <LandingPage onNavigateWindow={navigateToWindow} />
          </WorkspaceViewErrorBoundary>
        ) : activeWindow === 'admin' ? (
          <WorkspaceViewErrorBoundary resetKey="admin" onReturnHome={() => navigateToWindow('home')}>
            <Suspense fallback={<div className="min-h-screen w-full flex items-center justify-center bg-[#F6F6F4] dark:bg-[#09090B] text-xs font-mono text-neutral-500">Loading workspace…</div>}>
              <AdminAnalyticsPortal
                onExitAdmin={() => navigateToWindow('home')}
              />
            </Suspense>
          </WorkspaceViewErrorBoundary>
        ) : (
          <FullScreenWindowShell
            activeWindow={activeWindow}
            onNavigateWindow={navigateToWindow}
            onCloseToHome={() => navigateToWindow('home')}
            hideBottomAd={activeWindow === 'pricing' || activeWindow === 'vision'}
          >
            <WorkspaceViewErrorBoundary
              resetKey={`${paymentRegion}-${activeWindow}`}
              onReturnHome={() => navigateToWindow('home')}
            >
              <Suspense fallback={<div className="min-h-[50vh] w-full flex items-center justify-center text-xs font-mono text-neutral-500">Loading view…</div>}>
                {renderWorkspace()}
              </Suspense>
            </WorkspaceViewErrorBoundary>
          </FullScreenWindowShell>
        )}

        <LazyLiveAdvisorGate />

        {isAuthModalOpen && (
          <Suspense fallback={null}>
            <Login
              isModal={true}
              forceLock={false}
              featureReason={
                authModalReason ||
                (isGuestLocked ? 'Your guest preview has ended — Create a free account to continue' : undefined)
              }
              onDismiss={closeAuthModal}
              onSuccess={closeAuthModal}
              onReturnHome={() => {
                closeAuthModal();
                navigateToWindow('home');
              }}
            />
          </Suspense>
        )}

        {shouldShowUpgradeModal && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-neutral-950/40 dark:bg-black/65 backdrop-blur-sm overflow-y-auto"
              onClick={(e) => {
                if (e.target === e.currentTarget) closeUpgradeModal();
              }}
            >
              <div className="relative w-full max-w-5xl rounded-3xl bg-[#F6F6F4] dark:bg-[#0B0C11] border border-neutral-200 dark:border-white/10 shadow-2xl p-5 sm:p-8 my-auto max-h-[92vh] overflow-y-auto animate-enter">
                <button
                  type="button"
                  onClick={closeUpgradeModal}
                  aria-label="Close payments window"
                  className="hidden md:flex absolute top-5 right-5 w-9 h-9 rounded-full bg-neutral-200/80 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 items-center justify-center text-lg font-bold transition-colors cursor-pointer z-10"
                >
                  &times;
                </button>
                <Suspense fallback={<div className="min-h-[240px] w-full flex items-center justify-center text-xs font-mono text-neutral-500">Loading plans…</div>}>
                  <PricingWindow
                    isModal={true}
                    modalReason={upgradeModalReason}
                    onCloseModal={closeUpgradeModal}
                    onNavigateWindow={(win) => {
                      closeUpgradeModal();
                      navigateToWindow(win);
                    }}
                  />
                </Suspense>
              </div>
            </div>
          )}
      </div>
    </VoiceProvider>
  );
};

const App: React.FC = () => {
  return (
    <RootErrorBoundary>
      <FinMindProvider>
        <AppContent />
      </FinMindProvider>
    </RootErrorBoundary>
  );
};

export default App;