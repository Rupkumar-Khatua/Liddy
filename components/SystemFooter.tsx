import React, { useEffect, useRef, useState } from 'react';
import { WindowId } from '../types';
import { useFinMind } from '../context/FinMindContext';

interface SystemFooterProps {
  onNavigateWindow: (windowId: WindowId) => void;
}

interface WordmarkFinish {
  id: string;
  lightGradient: string;
  darkGradient: string;
}

const WORDMARK_FINISHES: WordmarkFinish[] = [
  {
    id: 'platinum',
    lightGradient:
      'linear-gradient(108deg, #18181B 0%, #52525B 26%, #A1A1AA 46%, #E4E4E7 52%, #3F3F46 66%, #18181B 100%)',
    darkGradient:
      'linear-gradient(108deg, #71717A 0%, #E4E4E7 26%, #FFFFFF 48%, #CBD5E1 56%, #71717A 78%, #E4E4E7 100%)',
  },
  {
    id: 'champagne',
    lightGradient:
      'linear-gradient(108deg, #451A03 0%, #92400E 28%, #D97706 48%, #FDE68A 54%, #78350F 68%, #451A03 100%)',
    darkGradient:
      'linear-gradient(108deg, #92400E 0%, #D97706 24%, #FDE68A 46%, #FFFBEB 54%, #B45309 68%, #F59E0B 100%)',
  },
  {
    id: 'cobalt',
    lightGradient:
      'linear-gradient(108deg, #0F172A 0%, #1E3A8A 26%, #1D4ED8 46%, #60A5FA 54%, #1E40AF 68%, #0F172A 100%)',
    darkGradient:
      'linear-gradient(108deg, #1D4ED8 0%, #3B82F6 26%, #DBEAFE 48%, #93C5FD 56%, #2563EB 76%, #60A5FA 100%)',
  },
  {
    id: 'monochrome',
    lightGradient:
      'linear-gradient(108deg, #09090B 0%, #27272A 36%, #52525B 50%, #27272A 64%, #09090B 100%)',
    darkGradient:
      'linear-gradient(108deg, #D4D4D8 0%, #FFFFFF 36%, #A1A1AA 50%, #FFFFFF 64%, #D4D4D8 100%)',
  },
];

const FINISH_INTERVAL_MS = 4500;

export const SystemFooter: React.FC<SystemFooterProps> = ({ onNavigateWindow }) => {
  const { paymentRegion, themeMode } = useFinMind();
  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const [finishIndex, setFinishIndex] = useState(0);
  const wordmarkWrapRef = useRef<HTMLDivElement | null>(null);
  const wordmarkStageRef = useRef<HTMLDivElement | null>(null);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Quiet autonomous material finish transition (zero visible labels/controls)
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      (window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.classList.contains('reduced-motion'));
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setFinishIndex((prev) => (prev + 1) % WORDMARK_FINISHES.length);
    }, FINISH_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, []);

  // Gentle scroll-linked vertical entrance (100% natural serif proportions)
  useEffect(() => {
    const wrap = wordmarkWrapRef.current;
    const stage = wordmarkStageRef.current;
    if (!wrap || !stage) return;

    const prefersReduced =
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.classList.contains('reduced-motion');

    if (prefersReduced) {
      stage.style.transform = 'translate3d(0, 0, 0)';
      stage.style.opacity = '1';
      return;
    }

    let rafId = 0;
    const update = () => {
      rafId = 0;
      const rect = wrap.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const raw = (vh - rect.top) / Math.max(160, rect.height * 0.9);
      const p = Math.max(0, Math.min(1, raw));
      const eased = 1 - Math.pow(1 - p, 3);
      const translateY = (1 - eased) * 26;
      const opacity = 0.35 + eased * 0.65;
      stage.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
      stage.style.opacity = opacity.toFixed(3);
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <footer
      id="section-footer"
      className="w-full mt-20 pt-14 overflow-x-clip border-t border-neutral-200 dark:border-white/10 bg-[#F7F7F5] dark:bg-[#09090B] transition-colors duration-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        {/* Platform Directory */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 lg:gap-12">
          <div className="space-y-3.5">
            <h4 className="text-xs font-semibold text-neutral-950 dark:text-white tracking-tight">
              Daily Money &amp; Wealth
            </h4>
            <ul className="space-y-2.5 text-[13px] text-neutral-600 dark:text-neutral-400">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('expenses')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Personal Expenses &amp; Spending
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('overview')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Stock Broker Portfolio Tracker
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('vision')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Mind Maps &amp; Slide Decks
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('vision')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Live Video Collaboration Rooms
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3.5">
            <h4 className="text-xs font-semibold text-neutral-950 dark:text-white tracking-tight">
              AI, Voice &amp; Studio
            </h4>
            <ul className="space-y-2.5 text-[13px] text-neutral-600 dark:text-neutral-400">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('agent')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Autonomous Liddy Voice Mode
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('agent')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Custom Skills &amp; MCP Builder
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('vision')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Vision Studio: Maps, Decks &amp; Video
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('settings')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  20+ Languages &amp; RTL Support
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3.5">
            <h4 className="text-xs font-semibold text-neutral-950 dark:text-white tracking-tight">
              Invoicing &amp; Ledger
            </h4>
            <ul className="space-y-2.5 text-[13px] text-neutral-600 dark:text-neutral-400">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('invoices')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Smart Client Invoicing
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('scanner')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Paper Bill &rarr; Digital OCR
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('expenses')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Personal Expense Ledger
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('invoices')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  {paymentRegion === 'IN' ? 'UPI QR & Gmail Receipts' : 'PayPal Links & Gmail Receipts'}
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3.5">
            <h4 className="text-xs font-semibold text-neutral-950 dark:text-white tracking-tight">
              Markets &amp; Intelligence
            </h4>
            <ul className="space-y-2.5 text-[13px] text-neutral-600 dark:text-neutral-400">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('markets')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Live Global Financial News
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('markets')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Real-Time Stock &amp; Earnings Feed
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('markets')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  US, India &amp; Europe Macro Pulse
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('agent')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Liddy AI Financial Operator
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3.5">
            <h4 className="text-xs font-semibold text-neutral-950 dark:text-white tracking-tight">
              Plans &amp; Preferences
            </h4>
            <ul className="space-y-2.5 text-[13px] text-neutral-600 dark:text-neutral-400">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('pricing')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Free, Pro &amp; Enterprise Plans
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('settings')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Themes, Languages &amp; Currency
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('profile')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Account &amp; Cloud Sync
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWindow('settings')}
                  className="hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors text-left cursor-pointer"
                >
                  Data Privacy &amp; Governance
                </button>
              </li>
            </ul>
          </div>
        </div>

        {/* Utility Row */}
        <div className="pt-8 border-t border-neutral-200 dark:border-white/10 flex flex-col sm:flex-row items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                onNavigateWindow('home');
                scrollToTop();
              }}
              className="inline-flex items-center gap-2.5 text-base font-display font-bold tracking-[-0.03em] text-neutral-950 dark:text-white cursor-pointer group shrink-0"
              aria-label="Liddy Home"
            >
              <span className="w-6 h-6 rounded-md bg-neutral-950 dark:bg-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <svg className="w-3.5 h-3.5" viewBox="0 0 32 32" fill="none" aria-hidden="true">
                  <path
                    d="M6 5C6 4.44772 6.44772 4 7 4H12C12.5523 4 13 4.44772 13 5V22H24C24.5523 22 25 22.4477 25 23V27C25 27.5523 24.5523 28 24 28H7C6.44772 28 6 27.5523 6 27V5Z"
                    className="fill-white dark:fill-neutral-950"
                  />
                  <path
                    d="M13 14L22 5C22.3905 4.60948 23.0237 4.60948 23.4142 5L26 7.58579C26.3905 7.97631 26.3905 8.60948 26 9L18 17H13V14Z"
                    fill="#1D4ED8"
                  />
                  <circle cx="24.5" cy="14.5" r="2.2" fill="#60A5FA" />
                </svg>
              </span>
              <span>Liddy</span>
            </button>
            <div className="h-4 w-px bg-neutral-300 dark:bg-white/15 hidden sm:block" />
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              &copy; {new Date().getFullYear()} Liddy. Everyday Financial &amp; Creative Workspace.
            </p>
          </div>

          <button
            type="button"
            onClick={scrollToTop}
            className="px-4 py-2 rounded-lg border border-neutral-300 dark:border-white/15 hover:border-neutral-950 dark:hover:border-white text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-2 min-h-[40px] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Return to top of page"
          >
            <span>Back to Top</span>
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
            </svg>
          </button>
        </div>
      </div>

      {/* Expansive Wide High-Contrast Editorial Serif Wordmark (Silent Auto-Transition, Zero Labels) */}
      <div
        ref={wordmarkWrapRef}
        className="w-full mt-12 sm:mt-16 pt-10 sm:pt-14 pb-8 sm:pb-12 border-t border-neutral-200/80 dark:border-white/[0.08] overflow-hidden select-none"
        aria-label="Liddy"
      >
        <div
          ref={wordmarkStageRef}
          className="relative w-full px-3 sm:px-6 flex items-center justify-center will-change-transform"
        >
          {/* Invisible sizing anchor using natural Cormorant Garamond proportions */}
          <div
            aria-hidden="true"
            className="w-full text-center font-semibold leading-[0.88] tracking-[0.18em] pl-[0.18em] invisible pointer-events-none whitespace-nowrap"
            style={{
              fontFamily: "'Cormorant Garamond', Georgia, serif",
              fontSize: 'clamp(4.6rem, 24.5vw, 24rem)',
            }}
          >
            Liddy
          </div>

          {/* Silently cross-fading metallic serif finishes */}
          {WORDMARK_FINISHES.map((finish, idx) => {
            const active = idx === finishIndex;
            const gradient = isDark ? finish.darkGradient : finish.lightGradient;
            return (
              <div
                key={finish.id}
                aria-hidden={!active}
                className="absolute inset-0 flex items-center justify-center px-3 sm:px-6 transition-opacity duration-[1400ms] ease-out pointer-events-none"
                style={{ opacity: active ? 1 : 0 }}
              >
                <span
                  className={`w-full text-center font-semibold leading-[0.88] tracking-[0.18em] pl-[0.18em] whitespace-nowrap bg-clip-text text-transparent ${
                    active ? 'liddy-wordmark-sheen' : ''
                  }`}
                  style={{
                    fontFamily: "'Cormorant Garamond', Georgia, serif",
                    fontSize: 'clamp(4.6rem, 24.5vw, 24rem)',
                    backgroundImage: gradient,
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                  }}
                >
                  Liddy
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </footer>
  );
};

export default SystemFooter;
