import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { WindowId } from '../types';
import { STUDIO_MEDIA } from '../src/assets/studioMedia';
import { useFinMind } from '../context/FinMindContext';
import { TopNavbar } from './TopNavbar';
import { SystemFooter } from './SystemFooter';
import { AdSlot } from './AdSlot';
import { LivePreviewConsole } from './home/LivePreviewConsole';
import { CATEGORICAL_CHART_PALETTE } from '../utils/chartPalette';
import { Interactive3DTilt } from './Interactive3DTilt';

const ArchitecturalReliefCanvas = lazy(() =>
  import('./home/ArchitecturalReliefCanvas').then((m) => ({
    default: m.ArchitecturalReliefCanvas,
  }))
);

function hasFastHardwareWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return !/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

const HeroArchitecturalFrame: React.FC<{ isDark: boolean }> = ({ isDark }) => (
  <div
    className={`relative w-full h-full rounded-2xl border overflow-hidden flex items-center justify-center ${
      isDark
        ? 'border-white/10 bg-[#0B0D14]'
        : 'border-neutral-200/90 bg-gradient-to-br from-white via-[#F6F7FA] to-[#EDF1F8]'
    }`}
    aria-hidden="true"
  >
    <div
      className="absolute inset-0"
      style={{
        backgroundImage: isDark
          ? 'radial-gradient(circle at 68% 34%, rgba(56,189,248,0.18), transparent 46%), radial-gradient(circle at 28% 72%, rgba(99,102,241,0.16), transparent 48%), linear-gradient(to right, rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.04) 1px, transparent 1px)'
          : 'radial-gradient(circle at 68% 34%, rgba(37,99,235,0.10), transparent 46%), radial-gradient(circle at 28% 72%, rgba(13,148,136,0.09), transparent 48%), linear-gradient(to right, rgba(17,17,19,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(17,17,19,0.045) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 100% 100%, 40px 40px, 40px 40px',
      }}
    />
    <div className="relative z-10 w-[82%] max-w-[380px] rounded-2xl border border-black/10 dark:border-white/15 bg-white/85 dark:bg-[#111520]/85 backdrop-blur-md shadow-[0_24px_60px_-24px_rgba(15,23,42,0.28)] p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
          <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
            Live Workspace
          </span>
        </div>
        <span className="text-[11px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
          +14.8%
        </span>
      </div>
      <div className="flex items-end gap-2 h-28 pt-2">
        {[58, 72, 49, 86, 67, 94, 78, 62].map((h, i) => (
          <div
            key={i}
            className="flex-1 rounded-t-md transition-transform duration-500"
            style={{
              height: `${h}%`,
              backgroundColor: CATEGORICAL_CHART_PALETTE[i % CATEGORICAL_CHART_PALETTE.length],
            }}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-200/80 dark:border-white/10">
        <div>
          <p className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">VOICE</p>
          <p className="text-xs font-semibold text-neutral-900 dark:text-white">Ready</p>
        </div>
        <div>
          <p className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">MARKETS</p>
          <p className="text-xs font-semibold text-neutral-900 dark:text-white">4 Regions</p>
        </div>
        <div>
          <p className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">INVOICES</p>
          <p className="text-xs font-semibold text-neutral-900 dark:text-white">Auto-PDF</p>
        </div>
      </div>
    </div>
  </div>
);

interface LandingPageProps {
  onNavigateWindow: (windowId: WindowId) => void;
}

type ChapterMediaKey =
  | 'superpowerVoiceMode'
  | 'superpowerAiOperator'
  | 'superpowerSkillsMcp'
  | 'superpowerVisionStudio'
  | 'superpowerLanguagesMoney';

interface ScrollChapter {
  id: string;
  num: string;
  windowId: WindowId;
  label: string;
  accent: string;
  headline: string;
  summary: string;
  detail: string;
  ctaLabel: string;
  mediaKey: ChapterMediaKey;
  mediaCaption: string;
  mediaAlt: string;
}

const getChapters = (): ScrollChapter[] => [
  {
    id: 'chapter-voice',
    num: '01',
    windowId: 'agent',
    label: 'Autonomous Liddy Voice Mode',
    accent: '#22D3EE',
    headline: 'Speak once. Watch the entire workspace move for you.',
    summary:
      'Dictate naturally to jump between tabs, log expenses, generate client invoices, filter charts, or launch a Vision Studio deck without touching a mouse.',
    detail:
      'When you switch views, Voice Mode folds into a compact draggable orb glowing in the exact cyan, violet, rose, and amber Aurora spectrum—and pauses for confirmation before deletes, emails, or payments.',
    ctaLabel: 'Try Voice in Liddy AI',
    mediaKey: 'superpowerVoiceMode',
    mediaCaption: 'Hands-free Aurora orb control & confirmation guardrails',
    mediaAlt: 'Futuristic 3D iridescent glass acoustic sphere hovering above obsidian fins with concentric cyan, violet, rose, and amber wave rings',
  },
  {
    id: 'chapter-ai',
    num: '02',
    windowId: 'agent',
    label: 'Liddy AI Financial Operator',
    accent: '#0D9488',
    headline: 'From messy statements to color-coded insight in seconds.',
    summary:
      'Liddy AI runs real financial workflows: deduplicating ledgers, normalizing merchants, flagging anomalies, compiling balance sheets, and drawing multi-color visual charts on demand.',
    detail:
      'Every answer pairs plain-language takeaways with structured tables and downloadable executive briefs so decisions happen immediately, not after hours in spreadsheets.',
    ctaLabel: 'Open Liddy AI',
    mediaKey: 'superpowerAiOperator',
    mediaCaption: 'Automated ledger cleansing, charts & executive briefs',
    mediaAlt: 'Futuristic 3D translucent glass ledger ribbons sweeping past ascending jewel-toned prism chart bars on brushed titanium',
  },
  {
    id: 'chapter-skills',
    num: '03',
    windowId: 'agent',
    label: 'Custom Skills & MCP Connectors',
    accent: '#8B5CF6',
    headline: 'Build your own Liddy skills and plug in any MCP tool.',
    summary:
      'Turn recurring workflows into reusable custom skills—weekly runway audits, tax prep checklists, or client follow-ups—and extend Liddy with Model Context Protocol (MCP) connectors.',
    detail:
      'Connect Google Workspace, internal webhooks, or custom MCP servers with one click, inspect tool diagnostics live, and share your sharpest playbooks across your workflow.',
    ctaLabel: 'Explore Skills & MCP',
    mediaKey: 'superpowerSkillsMcp',
    mediaCaption: 'User-built AI skills & extensible MCP tool ecosystem',
    mediaAlt: 'Futuristic 3D interlocking frosted crystal and brushed aluminum modular blocks connected by glowing violet and cyan optical filaments',
  },
  {
    id: 'chapter-vision',
    num: '04',
    windowId: 'vision',
    label: 'Vision Studio',
    accent: '#F59E0B',
    headline: 'Map strategy, craft crisp slide decks, and meet live in HD.',
    summary:
      'Vision Studio combines three creative surfaces in one room: an interactive mind-map canvas, presentation-ready HTML and PowerPoint slide decks, and live HD video collaboration rooms.',
    detail:
      'Drop in a brief or speak an idea directly through Voice Mode—watch branches organize, slide sequences take shape, and share the live link with your team in real time.',
    ctaLabel: 'Launch Vision Studio',
    mediaKey: 'superpowerVisionStudio',
    mediaCaption: 'Interactive Mind Maps, Decks & Live HD Video Rooms',
    mediaAlt: 'Futuristic 3D floating glass presentation panels and crystalline mind-map branch nodes illuminated by warm amber and sky-blue beams',
  },
  {
    id: 'chapter-languages',
    num: '05',
    windowId: 'settings',
    label: '20+ Languages & Everyday Money',
    accent: '#FB7185',
    headline: 'Work natively in 20+ languages—right alongside your ledger.',
    summary:
      'Switch the workspace instantaneously across 20+ global languages with true Right-to-Left (RTL) layout adaptation for Arabic, Urdu, Hebrew, and Persian.',
    detail:
      'Beneath the surface sits a unified everyday finance desk: personal expense analytics, stock holdings, receipt OCR, global market news, and clean digital invoicing.',
    ctaLabel: 'Choose Your Language',
    mediaKey: 'superpowerLanguagesMoney',
    mediaCaption: '20+ global languages, automatic RTL & unified daily money',
    mediaAlt: 'Futuristic 3D crystalline glass globe encircled by rose-gold, amber, and cyan meridian arcs beside floating glass currency and invoice slabs',
  },
];

const SPOTLIGHT_PILLARS = [
  {
    id: 'pillar-voice',
    num: '01',
    accent: '#3B82F6',
    glow: 'rgba(59, 130, 246, 0.24)',
    title: 'Autonomous Voice Mode',
    tagline: 'Dictate commands across every tab.',
    prompt: '“Open Expenses, add $48 for cloud hosting, then chart this week.”',
    cta: 'Launch Voice Studio',
    windowId: 'agent' as WindowId,
  },
  {
    id: 'pillar-mcp',
    num: '02',
    accent: '#8B5CF6',
    glow: 'rgba(139, 92, 246, 0.24)',
    title: 'Custom Skills & MCP',
    tagline: 'Author workflows & connect your tools.',
    prompt: 'Create reusable skills in plain English and attach live MCP servers.',
    cta: 'Build a Skill',
    windowId: 'agent' as WindowId,
  },
  {
    id: 'pillar-vision',
    num: '03',
    accent: '#14B8A6',
    glow: 'rgba(20, 184, 166, 0.24)',
    title: 'Vision Studio',
    tagline: 'Mind Maps, Slide Decks & HD Video Rooms.',
    prompt: 'Turn a two-sentence prompt into visual boards, decks, and live rooms.',
    cta: 'Open Vision Studio',
    windowId: 'vision' as WindowId,
  },
];

const LANGUAGE_SHOWCASE = [
  { name: 'English', code: 'EN', sample: 'Quiet financial clarity', rtl: false },
  { name: 'हिन्दी', code: 'HI', sample: 'स्पष्ट वित्तीय नियंत्रण', rtl: false },
  { name: 'Español', code: 'ES', sample: 'Claridad financiera total', rtl: false },
  { name: 'Français', code: 'FR', sample: 'Clarté financière absolue', rtl: false },
  { name: 'Deutsch', code: 'DE', sample: 'Finanzielle Klarheit', rtl: false },
  { name: '日本語', code: 'JA', sample: '静かな資産管理', rtl: false },
  { name: 'العربية', code: 'AR', sample: 'وضوح مالي كامل', rtl: true },
  { name: '中文', code: 'ZH', sample: '清晰的财务掌控', rtl: false },
  { name: 'Português', code: 'PT', sample: 'Clareza financeira', rtl: false },
  { name: '한국어', code: 'KO', sample: '명확한 재무 관리', rtl: false },
  { name: 'Italiano', code: 'IT', sample: 'Chiarezza finanziaria', rtl: false },
  { name: 'اردو', code: 'UR', sample: 'مالی وضاحت', rtl: true },
];

const SECURITY_GUARANTEES = [
  {
    num: '01',
    title: 'Try everything before signing up',
    body: 'Explore the interactive sandboxes, multi-color analytics, and core ledger workflows directly without a credit card wall.',
  },
  {
    num: '02',
    title: 'Confirmation before irreversible actions',
    body: 'Autonomous Voice Mode navigates and drafts freely, yet always pauses for explicit approval before deleting records, sending emails, or capturing payments.',
  },
  {
    num: '03',
    title: 'Transparent MCP & custom skill execution',
    body: 'Every user-built skill and MCP connector exposes clear diagnostics, so you always know which tool ran and what data it touched.',
  },
  {
    num: '04',
    title: 'Per-user isolated cloud storage',
    body: 'Expenses, portfolios, AI conversations, custom skills, and invoices are scoped strictly to the signed-in account with verified receipts.',
  },
];

const MULTI_COLOR_SNAPSHOT = [
  { label: 'Product', value: 86, color: CATEGORICAL_CHART_PALETTE[0] },
  { label: 'Cloud', value: 64, color: CATEGORICAL_CHART_PALETTE[1] },
  { label: 'AI Tools', value: 74, color: CATEGORICAL_CHART_PALETTE[2] },
  { label: 'Travel', value: 48, color: CATEGORICAL_CHART_PALETTE[3] },
  { label: 'Studio', value: 58, color: CATEGORICAL_CHART_PALETTE[4] },
  { label: 'Ops', value: 39, color: CATEGORICAL_CHART_PALETTE[5] },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigateWindow }) => {
  const { planTier, paymentRegion, themeMode } = useFinMind();
  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const chapters = useMemo(() => getChapters(), []);

  const scrollProgressRef = useRef<number>(0);
  const progressBarDomRef = useRef<HTMLDivElement | null>(null);
  const heroCopyRef = useRef<HTMLDivElement | null>(null);
  const heroVisualRef = useRef<HTMLDivElement | null>(null);
  const chapterStageRef = useRef<HTMLDivElement | null>(null);
  const chapterProgressRailRef = useRef<HTMLDivElement | null>(null);
  const chaptersSectionRef = useRef<HTMLElement | null>(null);

  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [visibleChapters, setVisibleChapters] = useState<Record<string, boolean>>({
    'chapter-voice': true,
  });
  const [activeLangCode, setActiveLangCode] = useState('EN');
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [enable3dHero, setEnable3dHero] = useState(false);

  // Defer WebGL Three.js hero until browser is idle AND confirmed hardware GPU
  useEffect(() => {
    if (!hasFastHardwareWebGL()) return;
    let cancelled = false;
    const enable = () => {
      if (!cancelled) setEnable3dHero(true);
    };
    const w = window as any;
    let idleId = 0;
    let timeoutId = 0;
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(enable, { timeout: 1800 });
    } else {
      timeoutId = window.setTimeout(enable, 1200);
    }
    return () => {
      cancelled = true;
      if (idleId && typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(idleId);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, []);

  // Single rAF-throttled scroll + cursor-depth motion engine
  useEffect(() => {
    const prefersReduced =
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
      document.documentElement.classList.contains('reduced-motion');
    const isFinePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;

    let rafId = 0;
    let pointerRafId = 0;
    let targetPx = 0;
    let targetPy = 0;
    let currentPx = 0;
    let currentPy = 0;

    const applyScrollMotion = () => {
      rafId = 0;
      const rootEl = document.scrollingElement || document.documentElement;
      const scrollY = window.scrollY || rootEl.scrollTop || 0;
      const maxScroll = Math.max(1, rootEl.scrollHeight - window.innerHeight);
      const progress = Math.max(0, Math.min(1, scrollY / maxScroll));
      scrollProgressRef.current = progress;

      if (progressBarDomRef.current) {
        progressBarDomRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
      }

      if (chaptersSectionRef.current && chapterProgressRailRef.current) {
        const rect = chaptersSectionRef.current.getBoundingClientRect();
        const span = Math.max(1, rect.height - window.innerHeight * 0.55);
        const chapterProg = Math.max(0, Math.min(1, (-rect.top + window.innerHeight * 0.25) / span));
        chapterProgressRailRef.current.style.transform = `scaleY(${chapterProg.toFixed(4)})`;
      }

      if (prefersReduced) return;

      const clampedY = Math.min(scrollY, 900);
      if (heroCopyRef.current) {
        heroCopyRef.current.style.transform = `translate3d(0, ${(clampedY * 0.08).toFixed(2)}px, 0)`;
      }
      if (heroVisualRef.current) {
        heroVisualRef.current.style.transform = `translate3d(${(currentPx * 10).toFixed(2)}px, ${(clampedY * -0.05 + currentPy * 8).toFixed(2)}px, 0)`;
      }
      if (chapterStageRef.current) {
        chapterStageRef.current.style.transform = `translate3d(${(currentPx * 8).toFixed(2)}px, ${(currentPy * 6).toFixed(2)}px, 0)`;
      }
    };

    const tickPointer = () => {
      pointerRafId = 0;
      currentPx += (targetPx - currentPx) * 0.09;
      currentPy += (targetPy - currentPy) * 0.09;

      const rootEl = document.scrollingElement || document.documentElement;
      const clampedY = Math.min(window.scrollY || rootEl.scrollTop || 0, 900);
      if (heroVisualRef.current && !prefersReduced) {
        heroVisualRef.current.style.transform = `translate3d(${(currentPx * 10).toFixed(2)}px, ${(clampedY * -0.05 + currentPy * 8).toFixed(2)}px, 0)`;
      }
      if (chapterStageRef.current && !prefersReduced) {
        chapterStageRef.current.style.transform = `translate3d(${(currentPx * 8).toFixed(2)}px, ${(currentPy * 6).toFixed(2)}px, 0)`;
      }

      if (Math.abs(targetPx - currentPx) > 0.002 || Math.abs(targetPy - currentPy) > 0.002) {
        pointerRafId = window.requestAnimationFrame(tickPointer);
      }
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(applyScrollMotion);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isFinePointer || prefersReduced) return;
      targetPx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      targetPy = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      if (!pointerRafId) pointerRafId = window.requestAnimationFrame(tickPointer);
    };

    applyScrollMotion();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    if (isFinePointer && !prefersReduced) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (pointerRafId) window.cancelAnimationFrame(pointerRafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  // IntersectionObserver for chapter reveals & sticky pinned image sync
  useEffect(() => {
    const elements = chapters
      .map((ch) => document.getElementById(ch.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    if (typeof IntersectionObserver !== 'function') {
      const allVisible: Record<string, boolean> = {};
      chapters.forEach((ch) => {
        allVisible[ch.id] = true;
      });
      setVisibleChapters(allVisible);
      return;
    }

    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setVisibleChapters((prev) =>
              prev[entry.target.id] ? prev : { ...prev, [entry.target.id]: true }
            );
          }
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -6% 0px' }
    );

    const activeObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length > 0) {
          const idx = chapters.findIndex((c) => c.id === visible[0].target.id);
          if (idx >= 0) setActiveChapterIdx(idx);
        }
      },
      { threshold: [0.2, 0.45, 0.7], rootMargin: '-22% 0px -34% 0px' }
    );

    elements.forEach((el) => {
      revealObserver.observe(el);
      activeObserver.observe(el);
    });

    return () => {
      revealObserver.disconnect();
      activeObserver.disconnect();
    };
  }, [chapters]);

  const activeChapter = chapters[activeChapterIdx] || chapters[0];
  const selectedLanguage =
    LANGUAGE_SHOWCASE.find((l) => l.code === activeLangCode) || LANGUAGE_SHOWCASE[0];

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F7F7F5] dark:bg-[#09090B] text-[#111113] dark:text-[#F4F4F5] transition-colors duration-200 flex flex-col">
      <TopNavbar
        onNavigateWindow={onNavigateWindow}
        scrollProgressBarRef={progressBarDomRef}
      />

      <main className="flex-1 w-full">
        {/* ================= 1. HERO SPLIT (Bold Editorial Headline + 3D Relief) ================= */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-12 md:pt-20 md:pb-16 lg:pt-24 lg:pb-20 overflow-x-clip">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
            <div ref={heroCopyRef} className="lg:col-span-6 space-y-6 will-change-transform">
              <p
                className="text-[13px] font-medium text-[#2563EB] dark:text-[#60A5FA] liddy-fade-up"
                style={{ animationDelay: '0ms' }}
              >
                AI voice operator, everyday finance, global markets &amp; studio
              </p>

              <h1
                className="font-display font-semibold tracking-[-0.035em] leading-[1.03] text-[#111113] dark:text-white"
                style={{ fontSize: 'clamp(2.55rem, 4.7vw, 4.35rem)', textWrap: 'balance' }}
              >
                <span className="block overflow-hidden pb-[0.06em]">
                  <span className="liddy-mask-line" style={{ animationDelay: '60ms' }}>
                    One intelligent
                  </span>
                </span>
                <span className="block overflow-hidden pb-[0.06em]">
                  <span className="liddy-mask-line" style={{ animationDelay: '150ms' }}>
                    command center
                  </span>
                </span>
                <span className="block overflow-hidden pb-[0.06em]">
                  <span className="liddy-mask-line" style={{ animationDelay: '240ms' }}>
                    for money &amp; vision.
                  </span>
                </span>
              </h1>

              <p
                className="text-base sm:text-[17px] text-[#555860] dark:text-[#A1A1AA] leading-[1.6] max-w-[56ch] liddy-fade-up"
                style={{ animationDelay: '300ms' }}
              >
                Track expenses, dashboards, client invoices, global exchanges, stocks, and live market news—powered by Autonomous Voice Mode, Liddy AI, custom Skills &amp; MCP, Vision Studio, and 20+ languages.
              </p>

              <div
                className="flex flex-wrap items-center gap-5 pt-2 liddy-fade-up"
                style={{ animationDelay: '380ms' }}
              >
                <button
                  type="button"
                  onClick={() => onNavigateWindow('overview')}
                  className="px-6 py-3 rounded-lg bg-[#111113] hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-[#09090B] text-sm font-semibold transition-all duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open Liddy Workspace
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('live-preview')}
                  className="text-sm font-medium text-[#111113] dark:text-neutral-200 hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer underline underline-offset-4 decoration-neutral-300 dark:decoration-white/25 hover:decoration-[#2563EB] dark:hover:decoration-[#60A5FA] whitespace-nowrap shrink-0"
                >
                  Explore Live Showcase &darr;
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 flex items-center justify-center">
              <div
                ref={heroVisualRef}
                className="w-full h-[340px] sm:h-[400px] lg:h-[460px] will-change-transform"
              >
                <Interactive3DTilt
                  maxTilt={4.5}
                  glareOpacity={0.14}
                  glareRadius="rounded-3xl"
                  className="w-full h-full"
                >
                  {enable3dHero ? (
                    <Suspense fallback={<HeroArchitecturalFrame isDark={isDark} />}>
                      <ArchitecturalReliefCanvas
                        scrollProgressRef={scrollProgressRef}
                        isDark={isDark}
                      />
                    </Suspense>
                  ) : (
                    <HeroArchitecturalFrame isDark={isDark} />
                  )}
                </Interactive3DTilt>
              </div>
            </div>
          </div>

          {/* Clean unboxed full-platform capability strip */}
          <div className="mt-14 pt-6 border-t border-neutral-200 dark:border-white/10 flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[13px] font-medium text-[#555860] dark:text-[#A1A1AA]">
            <span className="text-[#111113] dark:text-white">Autonomous Voice</span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-white/20">&middot;</span>
            <span>Liddy AI &amp; Custom Skills</span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-white/20">&middot;</span>
            <span>Vision Studio</span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-white/20">&middot;</span>
            <span>Smart Invoicing</span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-white/20">&middot;</span>
            <span>Expenses &amp; Analytics</span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-white/20">&middot;</span>
            <span>Global Exchanges &amp; Stocks</span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-white/20">&middot;</span>
            <span>Market News</span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-white/20">&middot;</span>
            <span>20+ Languages</span>
          </div>
        </section>

        {/* ================= 2. AUTO-CYCLING FULL-PLATFORM SHOWCASE ================= */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16 space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <h2
                className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#111113] dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                Feel the product live
              </h2>
              <p className="text-sm text-[#555860] dark:text-[#A1A1AA]">
                Watch every capability cycle automatically—hover or tap any tab to explore Voice, Liddy AI, Skills &amp; MCP, Vision Studio, Languages, Invoicing, Expenses, Dashboard Analytics, Global Exchanges, Stock Tracking, and Market News.
              </p>
            </div>
          </div>

          <LivePreviewConsole
            paymentRegion={paymentRegion}
            onNavigateWindow={onNavigateWindow}
          />
        </section>

        {/* ================= 2B. EVERYDAY FINANCE, GLOBAL MARKETS & NEWS GRID ================= */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-16 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-[0.16em] text-[#0D9488] font-semibold">
                Complete Financial Operating Suite
              </p>
              <h2
                className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.03em] text-[#111113] dark:text-white leading-[1.08]"
                style={{ textWrap: 'balance' }}
              >
                Every daily money and market tool—beautifully connected.
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                title: 'Smart Invoice Making',
                desc: 'Build crisp itemized bills with automatic taxes, receipt OCR, instant payment links, and multi-color aging & monthly analytics.',
                cta: 'Open Invoices',
                windowId: 'invoices' as WindowId,
                accent: CATEGORICAL_CHART_PALETTE[0],
              },
              {
                title: 'Personal Expense Tracking',
                desc: 'Log daily cash, card, and digital spends, spot unusual outliers, inspect weekday rhythm charts, and export XLSX, CSV, or PDF.',
                cta: 'Open Expenses',
                windowId: 'expenses' as WindowId,
                accent: CATEGORICAL_CHART_PALETTE[1],
              },
              {
                title: 'Dashboard & Analytics',
                desc: 'Unified cashflow velocity, rolling averages, expense allocation donuts, and distinct multi-color bars on every single chart.',
                cta: 'Open Dashboard',
                windowId: 'overview' as WindowId,
                accent: CATEGORICAL_CHART_PALETTE[2],
              },
              {
                title: 'Multi-Exchange Markets',
                desc: 'Follow benchmark indices across NYSE, NASDAQ, NSE, BSE, LSE, DAX, Nikkei, and Hang Seng from one fast market view.',
                cta: 'Explore Exchanges',
                windowId: 'markets' as WindowId,
                accent: CATEGORICAL_CHART_PALETTE[3],
              },
              {
                title: 'Stock Info & Tracking',
                desc: 'Inspect live quotes, track watchlists, and connect reference balances from Zerodha, Groww, Robinhood, Fidelity, and Schwab.',
                cta: 'Track Stocks',
                windowId: 'markets' as WindowId,
                accent: CATEGORICAL_CHART_PALETTE[4],
              },
              {
                title: 'Live Market & News Wire',
                desc: 'Stay ahead of macro policy moves, earnings momentum, fintech shifts, and curated global headlines alongside your holdings.',
                cta: 'Read News Wire',
                windowId: 'markets' as WindowId,
                accent: CATEGORICAL_CHART_PALETTE[5],
              },
            ].map((card) => (
              <Interactive3DTilt
                key={card.title}
                maxTilt={4.5}
                glareOpacity={0.12}
                glareRadius="rounded-2xl"
                className="h-full"
              >
                <div className="group h-full rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#111114] p-6 flex flex-col justify-between gap-6 transition-all duration-200 hover:border-neutral-400 dark:hover:border-white/25 hover:shadow-[0_18px_40px_-24px_rgba(15,23,42,0.3)] dark:hover:shadow-[0_18px_40px_-24px_rgba(0,0,0,0.65)]">
                  <div className="space-y-3">
                    <span
                      className="block w-8 h-1 rounded-full transition-all duration-300 group-hover:w-12"
                      style={{ backgroundColor: card.accent }}
                      aria-hidden="true"
                    />
                    <h3 className="font-display text-xl font-semibold tracking-tight text-[#111113] dark:text-white">
                      {card.title}
                    </h3>
                    <p className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                      {card.desc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateWindow(card.windowId)}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#111113] dark:text-white hover:text-[#2563EB] dark:hover:text-[#60A5FA] cursor-pointer w-fit"
                  >
                    <span>{card.cta}</span>
                    <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">&rarr;</span>
                  </button>
                </div>
              </Interactive3DTilt>
            ))}
          </div>
        </section>

        {/* ================= 3. DRAMATIC DARK SPOTLIGHT BAND (Bold Dark-Light Contrast) ================= */}
        <section className="w-full bg-[#0A0B0E] text-white py-20 md:py-28 my-8 border-y border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="space-y-3 max-w-2xl">
                <p className="text-xs font-mono uppercase tracking-[0.2em] text-[#60A5FA]">
                  Built to make people lean forward
                </p>
                <h2
                  className="font-display text-3xl sm:text-4xl md:text-5xl font-semibold tracking-[-0.03em] leading-[1.06]"
                  style={{ textWrap: 'balance' }}
                >
                  Not another spreadsheet. A living command surface.
                </h2>
              </div>
              <p className="text-sm sm:text-[15px] text-neutral-400 max-w-md leading-relaxed">
                Liddy pairs autonomous voice dictation, user-authored AI extensibility, and real-time visual rooms inside one cohesive workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {SPOTLIGHT_PILLARS.map((pillar) => (
                <Interactive3DTilt
                  key={pillar.id}
                  maxTilt={5.5}
                  glareOpacity={0.18}
                  glareRadius="rounded-2xl"
                  className="h-full"
                >
                  <div className="group relative h-full rounded-2xl border border-white/10 bg-[#12141A] p-7 flex flex-col justify-between gap-8 overflow-hidden transition-colors duration-300 hover:border-white/25">
                    <div
                      className="pointer-events-none absolute -top-20 -right-20 w-52 h-52 rounded-full blur-3xl opacity-60 group-hover:opacity-95 transition-opacity duration-500"
                      style={{ background: pillar.glow }}
                      aria-hidden="true"
                    />
                    <div className="relative space-y-4">
                      <span
                        className="block font-mono text-xs font-semibold tabular-nums"
                        style={{ color: pillar.accent }}
                      >
                        {pillar.num}
                      </span>
                      <h3 className="font-display text-2xl font-semibold tracking-tight text-white">
                        {pillar.title}
                      </h3>
                      <p className="text-sm text-neutral-300 font-medium">{pillar.tagline}</p>
                      <p className="text-xs font-mono text-neutral-300/90 leading-relaxed rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                        {pillar.prompt}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigateWindow(pillar.windowId)}
                      className="relative inline-flex items-center gap-2 text-sm font-semibold text-white hover:text-[#60A5FA] transition-colors cursor-pointer w-fit"
                    >
                      <span>{pillar.cta}</span>
                      <span
                        aria-hidden="true"
                        className="transition-transform duration-200 group-hover:translate-x-1"
                      >
                        &rarr;
                      </span>
                    </button>
                  </div>
                </Interactive3DTilt>
              ))}
            </div>
          </div>
        </section>

        {/* ================= 4. SCROLL-PINNED 5-CHAPTER STORY ================= */}
        <section
          ref={chaptersSectionRef}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24"
        >
          <div className="mb-12 lg:mb-16 max-w-2xl space-y-2.5">
            <p className="text-xs font-medium text-[#555860] dark:text-[#A1A1AA]">
              How everything works together
            </p>
            <h2
              className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.03em] text-[#111113] dark:text-white leading-[1.08]"
              style={{ textWrap: 'balance' }}
            >
              Five signature superpowers, one calm workspace.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-start">
            {/* Sticky Left Column */}
            <aside className="hidden lg:block lg:col-span-5 lg:sticky lg:top-24 space-y-7">
              <div ref={chapterStageRef} className="will-change-transform space-y-3.5">
                <div className="relative">
                  {/* Ambient spectrum glow synced to the active 3D superpower render */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-4 rounded-3xl blur-3xl opacity-35 dark:opacity-50 transition-all duration-700"
                    style={{
                      background: `radial-gradient(circle at 50% 48%, ${activeChapter.accent}55 0%, rgba(139,92,246,0.18) 42%, transparent 74%)`,
                    }}
                  />
                  <Interactive3DTilt
                    maxTilt={6}
                    glareOpacity={0.2}
                    glareRadius="rounded-2xl"
                    className="relative"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-neutral-200/80 dark:border-white/15 bg-[#0A0C12] shadow-[0_28px_60px_-24px_rgba(0,0,0,0.55)]">
                      {chapters.map((ch, idx) => {
                        const isActive = idx === activeChapterIdx;
                        const isPast = idx < activeChapterIdx;
                        const imgBroken = Boolean(imgErrors[ch.mediaKey]);
                        return (
                          <div
                            key={ch.id}
                            aria-hidden={!isActive}
                            className="absolute inset-0 transition-all duration-700 motion-reduce:transition-none"
                            style={{
                              transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
                              opacity: isActive ? 1 : 0,
                              clipPath: isActive
                                ? 'inset(0% 0% 0% 0%)'
                                : isPast
                                  ? 'inset(0% 0% 10% 0%)'
                                  : 'inset(10% 0% 0% 0%)',
                              transform: isActive
                                ? 'translate3d(0, 0, 0) scale(1)'
                                : isPast
                                  ? 'translate3d(0, -18px, 0) scale(1.05)'
                                  : 'translate3d(0, 22px, 0) scale(1.07)',
                            }}
                          >
                            {!imgBroken ? (
                              <img
                                src={STUDIO_MEDIA[ch.mediaKey]}
                                alt={ch.mediaAlt}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setImgErrors((prev) => ({ ...prev, [ch.mediaKey]: true }))
                                }
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col justify-between p-8 bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#09090B] text-white">
                                <span
                                  className="font-mono text-xs font-semibold tabular-nums"
                                  style={{ color: ch.accent }}
                                >
                                  {ch.num} / 05
                                </span>
                                <p className="font-display text-2xl font-semibold tracking-tight">
                                  {ch.label}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </Interactive3DTilt>
                </div>

                <div className="flex items-baseline justify-between gap-4 text-xs text-[#555860] dark:text-[#A1A1AA] px-0.5">
                  <span className="truncate">{activeChapter.mediaCaption}</span>
                  <span className="font-mono tabular-nums shrink-0 text-[#111113] dark:text-white font-medium">
                    {activeChapter.num} / 05
                  </span>
                </div>
              </div>

              <div className="relative pl-5">
                <div
                  className="absolute left-0 top-1 bottom-1 w-[1px] bg-neutral-200 dark:bg-white/10"
                  aria-hidden="true"
                >
                  <div
                    ref={chapterProgressRailRef}
                    className="w-full h-full bg-[#2563EB] dark:bg-[#60A5FA] origin-top"
                    style={{ transform: 'scaleY(0.1)', willChange: 'transform' }}
                  />
                </div>
                <nav aria-label="Workspace chapters" className="space-y-1">
                  {chapters.map((ch, idx) => {
                    const active = idx === activeChapterIdx;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => scrollToSection(ch.id)}
                        className={`w-full py-2.5 flex items-baseline gap-3.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'text-[#111113] dark:text-white'
                            : 'text-[#555860] dark:text-[#71717A] hover:text-[#111113] dark:hover:text-white'
                        }`}
                      >
                        <span
                          className="font-mono tabular-nums text-xs font-semibold"
                          style={{ color: active ? ch.accent : undefined }}
                        >
                          {ch.num}
                        </span>
                        <span
                          className={`text-[13px] transition-all ${
                            active ? 'font-semibold translate-x-0.5' : 'font-normal'
                          }`}
                        >
                          {ch.label}
                        </span>
                      </button>
                    );
                  })}
                </nav>
              </div>
            </aside>

            {/* Scrolling Right Column */}
            <div className="lg:col-span-7 space-y-20 lg:space-y-32">
              {chapters.map((ch) => {
                const isRevealed = Boolean(visibleChapters[ch.id]);
                const imgBroken = Boolean(imgErrors[ch.mediaKey]);

                return (
                  <article
                    key={ch.id}
                    id={ch.id}
                    className={`scroll-mt-28 lg:min-h-[420px] flex flex-col justify-center space-y-6 pb-14 lg:pb-16 border-b border-neutral-200 dark:border-white/10 last:border-b-0 last:pb-0 transition-all duration-700 motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${
                      isRevealed ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-8'
                    }`}
                    style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
                  >
                    <div className="flex items-baseline gap-3 text-xs text-[#555860] dark:text-[#A1A1AA]">
                      <span
                        className="font-mono tabular-nums font-semibold"
                        style={{ color: ch.accent }}
                      >
                        {ch.num}.
                      </span>
                      <span className="font-medium">{ch.label}</span>
                    </div>

                    <div className="space-y-4">
                      <h3
                        className="font-display text-2xl sm:text-3xl md:text-[36px] font-semibold tracking-[-0.025em] leading-[1.12] text-[#111113] dark:text-white max-w-2xl"
                        style={{ textWrap: 'balance' }}
                      >
                        {ch.headline}
                      </h3>
                      <p className="text-[15px] sm:text-base text-[#555860] dark:text-[#A1A1AA] leading-[1.65] max-w-[60ch]">
                        {ch.summary}
                      </p>
                      <p className="text-sm text-[#555860] dark:text-[#A1A1AA]/90 leading-[1.65] max-w-[60ch]">
                        {ch.detail}
                      </p>
                    </div>

                    <div className="lg:hidden w-full overflow-hidden rounded-2xl border border-neutral-200/80 dark:border-white/15 bg-[#0A0C12] shadow-[0_20px_48px_-20px_rgba(0,0,0,0.45)]">
                      {!imgBroken ? (
                        <img
                          src={STUDIO_MEDIA[ch.mediaKey]}
                          alt={ch.mediaAlt}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setImgErrors((prev) => ({ ...prev, [ch.mediaKey]: true }))
                          }
                          className="w-full aspect-[4/3] object-cover"
                        />
                      ) : (
                        <div className="aspect-[4/3] p-6 flex flex-col justify-between bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#09090B] text-white">
                          <span
                            className="font-mono text-xs font-semibold tabular-nums"
                            style={{ color: ch.accent }}
                          >
                            {ch.num} / 05
                          </span>
                          <p className="font-display text-xl font-semibold">{ch.label}</p>
                        </div>
                      )}
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => onNavigateWindow(ch.windowId)}
                        className="group text-sm font-semibold text-[#111113] dark:text-white hover:text-[#2563EB] dark:hover:text-[#60A5FA] inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <span>{ch.ctaLabel}</span>
                        <span
                          aria-hidden="true"
                          className="transition-transform duration-200 group-hover:translate-x-1"
                        >
                          &rarr;
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* ================= 5. FLAGSHIP BENTO: MULTI-COLOR CLARITY + 20+ LANGUAGES ================= */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24 border-t border-neutral-200 dark:border-white/10 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Multi-Color Visual Analytics Showcase */}
            <div className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#111114] p-7 sm:p-8 flex flex-col justify-between gap-8">
              <div className="space-y-2">
                <p className="text-xs font-mono uppercase tracking-[0.16em] text-[#0D9488] font-semibold">
                  Distinct Visual Grammar
                </p>
                <h3 className="font-display text-2xl font-semibold tracking-tight text-[#111113] dark:text-white">
                  Every category earns its own color.
                </h3>
                <p className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                  Charts across expenses, AI briefs, aging invoices, and admin analytics use a curated 8-color categorical palette so trends separate at a single glance.
                </p>
              </div>

              <div className="h-44 flex items-end justify-between gap-3 pt-4 border-t border-neutral-200/80 dark:border-white/10">
                {MULTI_COLOR_SNAPSHOT.map((bar) => (
                  <div key={bar.label} className="flex-1 h-full flex flex-col justify-end items-center gap-2">
                    <div
                      className="w-full rounded-t-lg transition-all duration-500"
                      style={{
                        height: `${bar.value}%`,
                        backgroundColor: bar.color,
                      }}
                    />
                    <span className="text-[11px] font-mono text-[#555860] dark:text-[#A1A1AA]">
                      {bar.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 20+ Languages Interactive Native Switcher */}
            <div className="lg:col-span-7 rounded-2xl border border-neutral-200 dark:border-white/10 bg-[#0A0B0E] text-white p-7 sm:p-8 flex flex-col justify-between gap-8">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-2 max-w-lg">
                  <p className="text-xs font-mono uppercase tracking-[0.16em] text-[#60A5FA] font-semibold">
                    20+ Global Languages
                  </p>
                  <h3 className="font-display text-2xl font-semibold tracking-tight text-white">
                    Native fluency &amp; automatic RTL built right in.
                  </h3>
                  <p className="text-sm text-neutral-400 leading-relaxed">
                    Tap any language below to preview how Liddy adapts immediately—including full Right-to-Left mirroring for Arabic and Urdu.
                  </p>
                </div>
                <span className="font-mono text-xs text-neutral-400 shrink-0">
                  {selectedLanguage.code} · {selectedLanguage.rtl ? 'RTL' : 'LTR'}
                </span>
              </div>

              <div
                dir={selectedLanguage.rtl ? 'rtl' : 'ltr'}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-5 py-4"
              >
                <p className="text-xs text-neutral-400 mb-1">{selectedLanguage.name}</p>
                <p className="font-display text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                  {selectedLanguage.sample}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {LANGUAGE_SHOWCASE.map((lang) => {
                  const active = lang.code === activeLangCode;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => setActiveLangCode(lang.code)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-white text-[#09090B] font-semibold'
                          : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.14]'
                      }`}
                    >
                      {lang.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Security Commitments */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start pt-10">
            <div className="lg:col-span-4 space-y-3">
              <p className="text-xs font-medium text-[#555860] dark:text-[#A1A1AA]">
                Security and trust
              </p>
              <h2
                className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#111113] dark:text-white leading-tight"
                style={{ textWrap: 'balance' }}
              >
                Autonomous power with human-in-the-loop safety.
              </h2>
              <p className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                Clear architectural safeguards across Voice Mode, custom skills, MCP connectors, and personal finance records.
              </p>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-10 border-t border-neutral-200 dark:border-white/10 pt-8 lg:border-t-0 lg:pt-0">
              {SECURITY_GUARANTEES.map((item) => (
                <div
                  key={item.num}
                  className="space-y-2 border-t border-neutral-200 dark:border-white/10 pt-5 first:border-t-0 first:pt-0 sm:first:border-t sm:first:pt-5"
                >
                  <span className="font-mono tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
                    {item.num}
                  </span>
                  <h3 className="text-base font-semibold text-[#111113] dark:text-white tracking-tight">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ================= 6. QUOTE & CLEAN 4-TIER USD PRICING ================= */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24 border-t border-neutral-200 dark:border-white/10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-start">
            <div className="lg:col-span-5 space-y-8">
              <blockquote className="text-xl sm:text-2xl font-medium tracking-[-0.015em] leading-[1.38] text-[#111113] dark:text-white">
                &ldquo;I dictate my morning review in Voice Mode, build my own custom skills once, and spin up decks in Vision Studio without leaving the tab. It genuinely feels like the future.&rdquo;
              </blockquote>
              <div className="flex items-center gap-4 pt-5 border-t border-neutral-200 dark:border-white/10">
                {!avatarFailed ? (
                  <img
                    src={STUDIO_MEDIA.avatarFounderPortrait}
                    alt="Ananya Rao, product designer and everyday investor"
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-11 h-11 rounded-lg object-cover shrink-0 grayscale contrast-[1.05]"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 font-semibold text-xs flex items-center justify-center shrink-0">
                    AR
                  </div>
                )}
                <div>
                  <p className="text-sm font-semibold text-[#111113] dark:text-white">Ananya Rao</p>
                  <p className="text-xs text-[#555860] dark:text-[#A1A1AA]">
                    Product Designer &amp; Daily Investor &middot; Bengaluru &amp; London
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#111113] dark:text-white">
                  Simple USD plans
                </h2>
                <span className="text-xs font-mono text-[#555860] dark:text-[#A1A1AA]">
                  Current tier: {planTier}
                </span>
              </div>

              <div className="divide-y divide-neutral-200 dark:divide-white/10 border-y border-neutral-200 dark:border-white/10 text-sm">
                {[
                  { name: 'Plus', detail: 'Flexible monthly access across Voice, AI, MCP & Vision Studio', price: '$15 / mo' },
                  { name: 'Growth', detail: 'Quarterly billing — save 13% vs monthly', price: '$39 / 3 mo' },
                  { name: 'Apex', detail: 'Annual flagship saving 34% ($9.92/mo effective)', price: '$119 / yr' },
                  { name: 'Enterprise', detail: 'One-time lifetime ownership license forever', price: '$999' },
                ].map((tier) => (
                  <div
                    key={tier.name}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-6"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 min-w-0">
                      <span className="font-semibold text-[#111113] dark:text-white w-24 shrink-0">
                        {tier.name}
                      </span>
                      <span className="text-xs sm:text-sm text-[#555860] dark:text-[#A1A1AA]">
                        {tier.detail}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-xs sm:text-sm font-medium text-[#111113] dark:text-white shrink-0">
                      {tier.price}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigateWindow('pricing')}
                  className="px-5 py-2.5 rounded-lg bg-[#111113] hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-[#09090B] text-xs font-semibold transition-all duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
                >
                  View USD Plans
                </button>
                <span className="text-xs text-[#555860] dark:text-[#A1A1AA]">
                  Free starter workspace stays open with 5 complimentary AI &amp; Studio runs.
                </span>
              </div>
            </div>
          </div>
        </section>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <AdSlot
            placementId="landing_mid_banner"
            onNavigateWindow={onNavigateWindow}
          />
        </div>

        {/* ================= 7. FAQ ================= */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-20 border-t border-neutral-200 dark:border-white/10 space-y-10">
          <div className="max-w-xl space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#111113] dark:text-white">
              Common questions
            </h2>
          </div>

          <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-10">
            <div className="space-y-2 border-t border-neutral-200 dark:border-white/10 pt-5">
              <dt className="text-base font-semibold text-[#111113] dark:text-white">
                What makes Autonomous Liddy Voice Mode different?
              </dt>
              <dd className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                It doesn&rsquo;t just chat back—it actively drives the interface. Say what you need and Liddy switches views, fills forms, logs transactions, builds decks, and folds into a calm floating orb while you keep working.
              </dd>
            </div>

            <div className="space-y-2 border-t border-neutral-200 dark:border-white/10 pt-5">
              <dt className="text-base font-semibold text-[#111113] dark:text-white">
                Can I build my own custom skills and MCP connectors?
              </dt>
              <dd className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                Yes. Inside Liddy AI you can author reusable custom skills in plain English and plug in external Model Context Protocol (MCP) connectors with live health diagnostics.
              </dd>
            </div>

            <div className="space-y-2 border-t border-neutral-200 dark:border-white/10 pt-5">
              <dt className="text-base font-semibold text-[#111113] dark:text-white">
                What can I create inside Vision Studio?
              </dt>
              <dd className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                Map out complex ideas on an interactive mind-map canvas, generate polished HTML and PowerPoint slide decks, and host live HD video collaboration rooms with screen sharing.
              </dd>
            </div>

            <div className="space-y-2 border-t border-neutral-200 dark:border-white/10 pt-5">
              <dt className="text-base font-semibold text-[#111113] dark:text-white">
                How many languages does Liddy support?
              </dt>
              <dd className="text-sm text-[#555860] dark:text-[#A1A1AA] leading-relaxed">
                Liddy supports 20+ global languages including English, Hindi, Spanish, French, German, Japanese, Chinese, Arabic, Urdu, Korean, Portuguese, and more—with automatic RTL layout switching where needed.
              </dd>
            </div>
          </dl>
        </section>

        {/* Closing CTA */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24 border-t border-neutral-200 dark:border-white/10 flex flex-col md:flex-row md:items-end justify-between gap-8">
          <div className="space-y-3 max-w-2xl">
            <h2
              className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.03em] text-[#111113] dark:text-white leading-[1.1]"
              style={{ textWrap: 'balance' }}
            >
              Speak your first command. Build your first skill.
            </h2>
            <p className="text-sm sm:text-base text-[#555860] dark:text-[#A1A1AA]">
              Open the workspace free—no credit card required to experience Liddy AI, Vision Studio, and 20+ languages.
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateWindow('overview')}
              className="px-6 py-3 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold transition-all duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
            >
              Enter Workspace &rarr;
            </button>
          </div>
        </section>
      </main>

      <SystemFooter onNavigateWindow={onNavigateWindow} />
    </div>
  );
};

export default LandingPage;
