import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PaymentRegion, WindowId } from '../../types';
import { CATEGORICAL_CHART_PALETTE, getCategoricalColor } from '../../utils/chartPalette';

interface LivePreviewConsoleProps {
  paymentRegion: PaymentRegion;
  onNavigateWindow: (windowId: WindowId) => void;
}

type ConsoleTab =
  | 'voice'
  | 'ai'
  | 'skills'
  | 'vision'
  | 'languages'
  | 'invoices'
  | 'expenses'
  | 'dashboard'
  | 'markets'
  | 'stocks'
  | 'news';

const AUTO_CYCLE_MS = 5200;

const TABS: Array<{ id: ConsoleTab; group: 'ai' | 'finance'; label: string; shortLabel: string; target: WindowId; accent: string }> = [
  { id: 'voice', group: 'ai', label: 'Autonomous Voice', shortLabel: 'Voice', target: 'agent', accent: '#3B82F6' },
  { id: 'ai', group: 'ai', label: 'Liddy AI', shortLabel: 'Liddy AI', target: 'agent', accent: '#0D9488' },
  { id: 'skills', group: 'ai', label: 'Skills & MCP', shortLabel: 'Skills & MCP', target: 'agent', accent: '#8B5CF6' },
  { id: 'vision', group: 'ai', label: 'Vision Studio', shortLabel: 'Vision', target: 'vision', accent: '#38BDF8' },
  { id: 'languages', group: 'ai', label: '20+ Languages', shortLabel: '20+ Lang', target: 'settings', accent: '#F59E0B' },
  { id: 'invoices', group: 'finance', label: 'Invoicing', shortLabel: 'Invoices', target: 'invoices', accent: '#10B981' },
  { id: 'expenses', group: 'finance', label: 'Expenses', shortLabel: 'Expenses', target: 'expenses', accent: '#E11D48' },
  { id: 'dashboard', group: 'finance', label: 'Dashboard', shortLabel: 'Dashboard', target: 'overview', accent: '#6366F1' },
  { id: 'markets', group: 'finance', label: 'Global Markets', shortLabel: 'Markets', target: 'markets', accent: '#0EA5E9' },
  { id: 'stocks', group: 'finance', label: 'Stock Tracker', shortLabel: 'Stocks', target: 'markets', accent: '#84CC16' },
  { id: 'news', group: 'finance', label: 'Market News', shortLabel: 'News', target: 'markets', accent: '#F97316' },
];

const VOICE_SCENARIOS = [
  {
    id: 'expense',
    command: '“Open Expenses, add $42 for Figma, and highlight this week’s top category.”',
    steps: ['Switched to Expenses', 'Logged $42 · Software', 'Highlighted top bar on chart'],
    result: 'Expenses · Auto-logged',
  },
  {
    id: 'invoice',
    command: '“Draft an invoice for Northbeam Design for $1,680 due in 14 days.”',
    steps: ['Opened Invoices Studio', 'Generated itemized bill LID-2026', 'Ready for instant delivery'],
    result: 'Invoices · Draft Ready',
  },
  {
    id: 'deck',
    command: '“Launch Vision Studio and build a 6-slide Q4 investor review deck.”',
    steps: ['Opened Vision Studio', 'Structured 6 editorial slides', 'Attached multi-color KPI bars'],
    result: 'Vision Studio · Deck Drafted',
  },
];

const AI_TASKS = [
  {
    id: 'cashflow',
    label: 'Expense Breakdown',
    insight: 'Cloud & software represent 38% of monthly outflows—consolidating idle seats unlocks $142/mo.',
    bars: [
      { name: 'Cloud', value: 84 },
      { name: 'Payroll', value: 96 },
      { name: 'Travel', value: 48 },
      { name: 'AI APIs', value: 66 },
      { name: 'Dining', value: 36 },
      { name: 'Studio', value: 58 },
    ],
  },
  {
    id: 'revenue',
    label: 'Invoiced vs Collected',
    insight: 'Collection velocity climbed to 91% this quarter—every bar carries its own distinct color for rapid scanning.',
    bars: [
      { name: 'Jan Inv', value: 62 },
      { name: 'Jan Col', value: 56 },
      { name: 'Feb Inv', value: 78 },
      { name: 'Feb Col', value: 71 },
      { name: 'Mar Inv', value: 92 },
      { name: 'Mar Col', value: 85 },
    ],
  },
];

const VISION_MODES = [
  {
    id: 'mindmap' as const,
    label: 'Mind Maps',
    title: 'Think visually on an infinite canvas',
    body: 'Turn messy thoughts or voice notes into structured, color-coded node trees you can expand, rearrange, and present live.',
  },
  {
    id: 'decks' as const,
    label: 'Slide Decks',
    title: 'Executive decks in seconds',
    body: 'Generate crisp editorial presentations with embedded multi-color charts exportable as interactive HTML, PDF, or PowerPoint.',
  },
  {
    id: 'rooms' as const,
    label: 'HD Video Rooms',
    title: 'Meet, share screens & present together',
    body: 'Spin up browser-native live video collaboration rooms directly inside Vision Studio without jumping to external meeting links.',
  },
];

const LANGUAGE_PREVIEWS = [
  { code: 'EN', name: 'English', greeting: 'Good Morning', nav: ['Overview', 'Expenses', 'AI Agent', 'Vision Studio'], rtl: false },
  { code: 'HI', name: 'हिन्दी', greeting: 'सुप्रभात', nav: ['ओवरव्यू', 'खर्च', 'लड्डी एआई', 'विज़न स्टूडियो'], rtl: false },
  { code: 'ES', name: 'Español', greeting: 'Buenos días', nav: ['Resumen', 'Gastos', 'Agente IA', 'Estudio'], rtl: false },
  { code: 'FR', name: 'Français', greeting: 'Bonjour', nav: ['Aperçu', 'Dépenses', 'Agent IA', 'Studio'], rtl: false },
  { code: 'AR', name: 'العربية', greeting: 'صباح الخير', nav: ['النظرة العامة', 'المصاريف', 'وكيل الذكاء', 'استوديو الرؤية'], rtl: true },
  { code: 'JA', name: '日本語', greeting: 'おはようございます', nav: ['概要', '支出', 'AIエージェント', 'ビジョン'], rtl: false },
  { code: 'DE', name: 'Deutsch', greeting: 'Guten Morgen', nav: ['Übersicht', 'Ausgaben', 'KI-Agent', 'Studio'], rtl: false },
  { code: 'UR', name: 'اردو', greeting: 'صبح بخیر', nav: ['خلاصہ', 'اخراجات', 'اے آئی', 'ویژن اسٹوڈیو'], rtl: true },
];

const EXCHANGES: Record<'US' | 'IN' | 'EU' | 'ASIA', Array<{ name: string; ticker: string; price: string; delta: string; pos: boolean }>> = {
  US: [
    { name: 'S&P 500', ticker: 'SPX', price: '6,042.18', delta: '+0.84%', pos: true },
    { name: 'NASDAQ 100', ticker: 'NDX', price: '21,712.40', delta: '+1.21%', pos: true },
    { name: 'Dow Jones', ticker: 'DJI', price: '43,891.10', delta: '-0.18%', pos: false },
  ],
  IN: [
    { name: 'NIFTY 50', ticker: 'NSE', price: '24,618.55', delta: '+0.76%', pos: true },
    { name: 'SENSEX', ticker: 'BSE', price: '81,244.12', delta: '+0.69%', pos: true },
    { name: 'NIFTY Bank', ticker: 'BANK', price: '52,890.40', delta: '+0.42%', pos: true },
  ],
  EU: [
    { name: 'FTSE 100', ticker: 'LSE', price: '8,314.20', delta: '+0.31%', pos: true },
    { name: 'DAX 40', ticker: 'XETRA', price: '20,185.65', delta: '+0.95%', pos: true },
    { name: 'CAC 40', ticker: 'PAR', price: '7,412.88', delta: '-0.24%', pos: false },
  ],
  ASIA: [
    { name: 'Nikkei 225', ticker: 'TSE', price: '39,640.50', delta: '+1.08%', pos: true },
    { name: 'Hang Seng', ticker: 'HKEX', price: '20,012.30', delta: '+0.54%', pos: true },
    { name: 'KOSPI', ticker: 'KRX', price: '2,498.15', delta: '-0.12%', pos: false },
  ],
};

const SAMPLE_STOCKS = [
  { ticker: 'NVDA', name: 'NVIDIA Corp.', exchange: 'NASDAQ', price: '$142.85', change: '+2.41%', pos: true, weight: 88 },
  { ticker: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', price: '$248.10', change: '+0.92%', pos: true, weight: 74 },
  { ticker: 'MSFT', name: 'Microsoft', exchange: 'NASDAQ', price: '$442.30', change: '+1.14%', pos: true, weight: 66 },
  { ticker: 'TCS', name: 'Tata Consultancy', exchange: 'NSE', price: '₹4,185', change: '+0.63%', pos: true, weight: 52 },
];

const NEWS_ITEMS = [
  { tag: 'Macro', title: 'Global central banks signal measured pace heading into Q1 liquidity cycle', source: 'Market Wire', time: '8m ago' },
  { tag: 'Equities', title: 'Semiconductor & cloud infrastructure leaders pace NASDAQ and Nikkei gains', source: 'Earnings Pulse', time: '22m ago' },
  { tag: 'Fintech', title: 'Cross-border instant invoicing adoption jumps 38% among independent teams', source: 'Treasury Brief', time: '41m ago' },
  { tag: 'Commodities', title: 'Brent steadies near range support as shipping indices normalize across routes', source: 'Global Desk', time: '1h ago' },
];

export const LivePreviewConsole: React.FC<LivePreviewConsoleProps> = ({
  paymentRegion,
  onNavigateWindow,
}) => {
  const isIndia = paymentRegion === 'IN';
  const cur = isIndia ? '₹' : '$';

  const [activeTab, setActiveTab] = useState<ConsoleTab>('voice');
  const [isHovered, setIsHovered] = useState(false);
  const [isPausedManually, setIsPausedManually] = useState(false);
  const [cycleProgress, setCycleProgress] = useState(0);

  // Interactive demo state
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [voiceActivePulse, setVoiceActivePulse] = useState(false);
  const [aiTaskIdx, setAiTaskIdx] = useState(0);
  const [customSkillName, setCustomSkillName] = useState('Weekly Cash Audit');
  const [customSkillTrigger, setCustomSkillTrigger] = useState('audit, runway, burn');
  const [connectorUrl, setConnectorUrl] = useState('https://mcp.mycompany.io/ledger');
  const [visionMode, setVisionMode] = useState<'mindmap' | 'decks' | 'rooms'>('mindmap');
  const [deckSlideIdx, setDeckSlideIdx] = useState(0);
  const [langCode, setLangCode] = useState('EN');
  const [invoiceStatus, setInvoiceStatus] = useState<'unpaid' | 'paid'>('unpaid');
  const [selectedExchange, setSelectedExchange] = useState<'US' | 'IN' | 'EU' | 'ASIA'>('US');
  const [selectedNewsTag, setSelectedNewsTag] = useState<string>('All');
  const [selectedStockIdx, setSelectedStockIdx] = useState(0);

  const isAutoPaused = isHovered || isPausedManually;
  const elapsedRef = useRef(0);

  // Smooth auto-cycle engine (pauses automatically on hover/click or reduced motion)
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isAutoPaused || prefersReduced) return;

    const tickMs = 80;
    let startedAt = Date.now() - elapsedRef.current;
    const timer = window.setInterval(() => {
      const nextElapsed = Date.now() - startedAt;
      if (nextElapsed >= AUTO_CYCLE_MS) {
        elapsedRef.current = 0;
        startedAt = Date.now();
        setCycleProgress(0);
        setActiveTab((prev) => {
          const idx = TABS.findIndex((t) => t.id === prev);
          return TABS[(idx + 1) % TABS.length].id;
        });
      } else {
        elapsedRef.current = nextElapsed;
        setCycleProgress(nextElapsed / AUTO_CYCLE_MS);
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [isAutoPaused]);

  const handleSelectTab = (tab: ConsoleTab) => {
    setActiveTab(tab);
    setIsPausedManually(true);
    elapsedRef.current = 0;
    setCycleProgress(0);
  };

  const activeTabMeta = useMemo(
    () => TABS.find((t) => t.id === activeTab) || TABS[0],
    [activeTab]
  );

  const activeScenario = VOICE_SCENARIOS[scenarioIdx] || VOICE_SCENARIOS[0];
  const activeAiTask = AI_TASKS[aiTaskIdx] || AI_TASKS[0];
  const activeLang = LANGUAGE_PREVIEWS.find((l) => l.code === langCode) || LANGUAGE_PREVIEWS[0];
  const activeStock = SAMPLE_STOCKS[selectedStockIdx] || SAMPLE_STOCKS[0];
  const filteredNews =
    selectedNewsTag === 'All'
      ? NEWS_ITEMS
      : NEWS_ITEMS.filter((n) => n.tag === selectedNewsTag);

  const maxAiVal = Math.max(...activeAiTask.bars.map((b) => b.value), 1);

  return (
    <div
      id="live-preview"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="w-full rounded-2xl border border-neutral-200 dark:border-white/10 bg-[#0A0B0E] text-white overflow-hidden shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)]"
    >
      {/* Tab Bar + Auto-Cycle Controls */}
      <div className="border-b border-white/10 bg-white/[0.02]">
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-white/[0.06]">
          <div className="flex items-center gap-2.5 text-xs text-neutral-400 min-w-0">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: activeTabMeta.accent }}
              aria-hidden="true"
            />
            <span className="font-mono uppercase tracking-[0.14em] text-neutral-300 truncate">
              {activeTabMeta.group === 'ai' ? 'AI & Creative Studio' : 'Finance, Markets & News'}
            </span>
            <span className="hidden sm:inline text-neutral-600">&middot;</span>
            <span className="hidden sm:inline text-neutral-500">
              {isAutoPaused ? 'Paused' : 'Auto-switching'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIsPausedManually((p) => !p);
                elapsedRef.current = 0;
                setCycleProgress(0);
              }}
              className="px-2.5 py-1 rounded-md border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-[11px] font-mono text-neutral-200 cursor-pointer whitespace-nowrap"
            >
              {isPausedManually ? 'Resume Auto' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={() => onNavigateWindow(activeTabMeta.target)}
              className="text-xs font-semibold text-[#60A5FA] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Open {activeTabMeta.shortLabel} &rarr;
            </button>
          </div>
        </div>

        {/* Scrollable Full-Suite Tab Strip with Smooth Progress Indicator */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar px-3 sm:px-5 py-2.5" role="tablist" aria-label="Liddy product tour">
          {TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectTab(tab.id)}
                className={`relative px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 overflow-hidden ${
                  active
                    ? 'bg-white text-[#0A0B0E]'
                    : 'text-neutral-300 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                {active && (
                  <span
                    className="absolute left-0 bottom-0 h-[2.5px] w-full origin-left transition-none"
                    style={{
                      backgroundColor: tab.accent,
                      transform: `scaleX(${isAutoPaused ? 1 : Math.max(0.04, cycleProgress).toFixed(3)})`,
                    }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Panel Body */}
      <div className="p-6 sm:p-8 lg:p-10 min-h-[380px] flex flex-col justify-center">
        {/* 1. AUTONOMOUS VOICE */}
        {activeTab === 'voice' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-5 flex flex-col items-center justify-center py-4 space-y-5">
              <button
                type="button"
                onClick={() => setVoiceActivePulse((p) => !p)}
                aria-label="Toggle live voice orb preview"
                className="relative flex items-center justify-center w-40 h-40 rounded-full cursor-pointer focus:outline-none"
              >
                <span
                  className={`absolute inset-0 rounded-full transition-all duration-500 ${
                    voiceActivePulse ? 'bg-blue-500/25 scale-110 blur-2xl' : 'bg-white/15 scale-100 blur-xl'
                  }`}
                />
                <span
                  className="relative w-28 h-28 rounded-full transition-all duration-500 shadow-2xl border border-white/70"
                  style={{
                    background: voiceActivePulse
                      ? 'radial-gradient(circle at 30% 26%, #F0F9FF 0%, #7DD3FC 28%, #2563EB 68%, #1D4ED8 100%)'
                      : 'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #F8FAFC 48%, #CBD5E1 88%, #94A3B8 100%)',
                    boxShadow: voiceActivePulse
                      ? '0 0 44px rgba(59, 130, 246, 0.72)'
                      : '0 0 28px rgba(255, 255, 255, 0.45)',
                  }}
                />
              </button>
              <p className="text-xs font-mono text-neutral-400">
                {voiceActivePulse ? 'Active · Executing spoken command' : 'Tap orb to preview idle ↔ active shift'}
              </p>
            </div>

            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#60A5FA]">Hands-free workspace operator</p>
                <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                  Speak naturally. Liddy drives every tab, chart, and invoice.
                </h3>
              </div>

              <div className="flex flex-wrap gap-2">
                {VOICE_SCENARIOS.map((sc, idx) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => {
                      setScenarioIdx(idx);
                      setVoiceActivePulse(true);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      idx === scenarioIdx
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {sc.result}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-5 space-y-3">
                <p className="text-sm sm:text-base font-medium text-white">{activeScenario.command}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 border-t border-white/10 text-xs text-neutral-300 font-mono">
                  {activeScenario.steps.map((step, i) => (
                    <span key={step} className="inline-flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getCategoricalColor(i) }} />
                      {step}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. LIDDY AI */}
        {activeTab === 'ai' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-medium text-[#2DD4BF]">Autonomous financial execution</p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                Ask for any financial analysis. Every bar comes color-coded.
              </h3>
              <p className="text-sm text-neutral-400 leading-relaxed">
                Cleanse duplicates, reconcile vendor spends, compare invoiced vs. collected cashflow, and generate multi-color visual charts directly inside chat or exported PDF/HTML reports.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {AI_TASKS.map((task, idx) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => setAiTaskIdx(idx)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      idx === aiTaskIdx
                        ? 'bg-[#0D9488] text-white'
                        : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {task.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-white/10 bg-white/[0.03] p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span className="font-medium text-neutral-200">{activeAiTask.label}</span>
                <span className="font-mono">Distinct color per bar</span>
              </div>
              <div className="h-44 flex items-end justify-between gap-3 pt-2">
                {activeAiTask.bars.map((bar, idx) => {
                  const pct = Math.max(12, Math.round((bar.value / maxAiVal) * 100));
                  const barColor = getCategoricalColor(idx);
                  return (
                    <div key={bar.name} className="flex-1 h-full flex flex-col justify-end items-center gap-2">
                      <span className="text-[11px] font-mono tabular-nums text-neutral-300">
                        {bar.value}
                      </span>
                      <div
                        className="w-full rounded-t-lg transition-all duration-500"
                        style={{ height: `${pct}%`, backgroundColor: barColor }}
                      />
                      <span className="text-[11px] font-mono text-neutral-400 truncate max-w-full">
                        {bar.name}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-neutral-300 leading-relaxed pt-3 border-t border-white/10">
                <span className="font-semibold text-white">Takeaway: </span>
                {activeAiTask.insight}
              </p>
            </div>
          </div>
        )}

        {/* 3. CUSTOM SKILLS & MCP */}
        {activeTab === 'skills' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-medium text-[#A78BFA]">Build your own extensions</p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                Custom Skills &amp; live MCP connectors you design yourself.
              </h3>
              <div className="space-y-3 pt-1">
                <label className="block space-y-1">
                  <span className="text-[11px] text-neutral-400">Skill name</span>
                  <input
                    type="text"
                    value={customSkillName}
                    onChange={(e) => setCustomSkillName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white/[0.06] border border-white/15 text-sm text-white focus:outline-none focus:border-[#A78BFA]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-neutral-400">Trigger keywords</span>
                  <input
                    type="text"
                    value={customSkillTrigger}
                    onChange={(e) => setCustomSkillTrigger(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white/[0.06] border border-white/15 text-sm text-white focus:outline-none focus:border-[#A78BFA]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-neutral-400">MCP endpoint</span>
                  <input
                    type="text"
                    value={connectorUrl}
                    onChange={(e) => setConnectorUrl(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white/[0.06] border border-white/15 text-xs font-mono text-neutral-200 focus:outline-none focus:border-[#A78BFA]"
                  />
                </label>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#121318] p-5 sm:p-6 space-y-4 font-mono text-xs overflow-x-auto">
              <div className="flex items-center justify-between text-neutral-400 border-b border-white/10 pb-3">
                <span>Custom Skill Blueprint</span>
                <span className="text-[#A78BFA]">Ready to attach</span>
              </div>
              <pre className="text-neutral-200 leading-relaxed whitespace-pre-wrap break-words">{`skill:
  name: "${(customSkillName || 'Custom Finance Skill').trim()}"
  triggers: [${(customSkillTrigger || 'finance, audit')
    .split(',')
    .map((s) => `"${s.trim()}"`)
    .filter(Boolean)
    .join(', ')}]
  mode: user-authored

mcp_connector:
  endpoint: "${(connectorUrl || 'https://mcp.example/finance').trim()}"
  auth: scoped-bearer
  diagnostics: live inside AI Agent`}</pre>
            </div>
          </div>
        )}

        {/* 4. VISION STUDIO */}
        {activeTab === 'vision' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <p className="text-xs font-medium text-[#38BDF8]">Visual creation &amp; meetings</p>
                <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                  Mind Maps, Slide Decks &amp; Live HD Video Rooms.
                </h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {VISION_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setVisionMode(m.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                      visionMode === m.id ? 'bg-[#38BDF8] text-[#0A0B0E]' : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {visionMode === 'mindmap' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center rounded-xl border border-white/10 bg-white/[0.03] p-6">
                <div className="lg:col-span-5 space-y-2">
                  <h4 className="text-lg font-semibold text-white">{VISION_MODES[0].title}</h4>
                  <p className="text-sm text-neutral-400 leading-relaxed">{VISION_MODES[0].body}</p>
                </div>
                <div className="lg:col-span-7 grid grid-cols-3 gap-3 items-center text-xs">
                  <div className="space-y-2.5">
                    <div className="p-3 rounded-lg border border-[#2563EB]/50 bg-[#2563EB]/15 text-blue-100">Q4 Targets</div>
                    <div className="p-3 rounded-lg border border-[#0D9488]/50 bg-[#0D9488]/15 text-teal-100">Margin Discipline</div>
                  </div>
                  <div className="p-4 rounded-xl border border-white/30 bg-white/10 text-center font-semibold text-white">
                    Strategy Map
                  </div>
                  <div className="space-y-2.5">
                    <div className="p-3 rounded-lg border border-[#7C3AED]/50 bg-[#7C3AED]/15 text-violet-100">Global Launch</div>
                    <div className="p-3 rounded-lg border border-[#D97706]/50 bg-[#D97706]/15 text-amber-100">Client Growth</div>
                  </div>
                </div>
              </div>
            )}

            {visionMode === 'decks' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center rounded-xl border border-white/10 bg-white/[0.03] p-6">
                <div className="lg:col-span-5 space-y-3">
                  <h4 className="text-lg font-semibold text-white">{VISION_MODES[1].title}</h4>
                  <p className="text-sm text-neutral-400 leading-relaxed">{VISION_MODES[1].body}</p>
                  <div className="flex gap-2">
                    {[0, 1, 2].map((i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setDeckSlideIdx(i)}
                        className={`px-3 py-1.5 rounded-md text-xs font-mono cursor-pointer ${
                          deckSlideIdx === i ? 'bg-white text-[#0A0B0E] font-bold' : 'bg-white/10 text-neutral-300'
                        }`}
                      >
                        Slide 0{i + 1}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="lg:col-span-7 aspect-[16/9] rounded-xl bg-[#F6F6F4] text-[#111114] p-6 flex flex-col justify-between">
                  <div className="flex justify-between text-[11px] font-mono text-neutral-500">
                    <span>LIDDY DECK</span>
                    <span>0{deckSlideIdx + 1} / 03</span>
                  </div>
                  <div className="space-y-2">
                    <p className="font-display text-2xl font-bold tracking-tight">
                      {deckSlideIdx === 0 ? 'Annual Strategy Review' : deckSlideIdx === 1 ? 'Multi-Color Capital Mix' : 'Team Execution Roadmap'}
                    </p>
                    <div className="flex gap-2 h-14 items-end pt-2">
                      {[42, 68, 86, 54, 95, 73].map((h, i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-t"
                          style={{ height: `${h}%`, backgroundColor: CATEGORICAL_CHART_PALETTE[i] }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {visionMode === 'rooms' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center rounded-xl border border-white/10 bg-white/[0.03] p-6">
                <div className="lg:col-span-5 space-y-2">
                  <h4 className="text-lg font-semibold text-white">{VISION_MODES[2].title}</h4>
                  <p className="text-sm text-neutral-400 leading-relaxed">{VISION_MODES[2].body}</p>
                </div>
                <div className="lg:col-span-7 grid grid-cols-2 gap-3 text-xs font-mono">
                  {['Host · Presenting Deck', 'Finance Lead · Live', 'Design Partner · Mic On', 'Advisor · Screen View'].map((tile, i) => (
                    <div
                      key={tile}
                      className="aspect-[16/9] rounded-xl border border-white/15 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-3 flex flex-col justify-end"
                    >
                      <span className="inline-flex items-center gap-2 text-neutral-200">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: getCategoricalColor(i) }} />
                        {tile}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. 20+ LANGUAGES */}
        {activeTab === 'languages' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-medium text-[#F59E0B]">20+ global languages &amp; RTL</p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                Use Liddy fluently in your own language.
              </h3>
              <div className="flex flex-wrap gap-2">
                {LANGUAGE_PREVIEWS.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => setLangCode(lang.code)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      lang.code === langCode ? 'bg-white text-[#0A0B0E] font-semibold' : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {lang.name}
                  </button>
                ))}
              </div>
            </div>

            <div
              dir={activeLang.rtl ? 'rtl' : 'ltr'}
              className="lg:col-span-7 rounded-xl border border-white/10 bg-white/[0.04] p-6 space-y-5"
            >
              <div className="flex items-center justify-between text-xs font-mono text-neutral-400">
                <span>LIDDY</span>
                <span>{activeLang.code} · {activeLang.rtl ? 'RTL' : 'LTR'}</span>
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-neutral-300 border-b border-white/10 pb-3">
                {activeLang.nav.map((item) => (
                  <span key={item}>{item}</span>
                ))}
              </div>
              <p className="font-display text-3xl font-semibold text-white">{activeLang.greeting}</p>
            </div>
          </div>
        )}

        {/* 6. SMART INVOICING */}
        {activeTab === 'invoices' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-medium text-[#10B981]">Client billing &amp; receipt OCR</p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                Clean itemized invoicing with instant settlement links.
              </h3>
              <p className="text-sm text-neutral-400 leading-relaxed">
                Issue invoices with taxes, discounts, payment links ({isIndia ? 'UPI QR' : 'PayPal'}), scan paper bills via OCR straight into digital drafts, and track every aging and monthly bar in distinct colors.
              </p>
              <button
                type="button"
                onClick={() => setInvoiceStatus((s) => (s === 'paid' ? 'unpaid' : 'paid'))}
                className="px-4 py-2 rounded-lg bg-[#10B981] hover:bg-emerald-500 text-[#0A0B0E] text-xs font-bold cursor-pointer"
              >
                Toggle Status: {invoiceStatus === 'paid' ? 'Paid' : 'Pending'}
              </button>
            </div>

            <div className="lg:col-span-7 rounded-xl bg-white text-[#111114] p-6 space-y-4">
              <div className="flex items-start justify-between border-b border-neutral-200 pb-3">
                <div>
                  <p className="font-mono text-[11px] text-neutral-500">INVOICE · LID-2026-0418</p>
                  <p className="text-lg font-bold">Northbeam Advisory</p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold uppercase ${
                    invoiceStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {invoiceStatus}
                </span>
              </div>
              <div className="space-y-2 text-xs font-mono">
                <div className="flex justify-between">
                  <span className="font-sans text-neutral-700">Quarterly Financial Systems Setup</span>
                  <span className="font-bold">{cur}{isIndia ? '28,000' : '1,200.00'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-neutral-700">Analytics &amp; Tax Reconciliation</span>
                  <span className="font-bold">{cur}{isIndia ? '12,000' : '480.00'}</span>
                </div>
              </div>
              <div className="flex justify-between items-baseline border-t border-neutral-200 pt-3">
                <span className="text-xs font-semibold text-neutral-500">Total Due</span>
                <span className="text-2xl font-mono font-extrabold">{cur}{isIndia ? '40,000' : '1,680.00'}</span>
              </div>
            </div>
          </div>
        )}

        {/* 7. EXPENSE TRACKING */}
        {activeTab === 'expenses' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-3">
              <p className="text-xs font-medium text-[#FB7185]">Daily ledger &amp; anomaly radar</p>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                Track every dollar by category, weekday &amp; payment rail.
              </h3>
              <p className="text-sm text-neutral-400 leading-relaxed">
                Log cash, card, or UPI expenses manually, scan receipts automatically, detect unusual spending outliers, and export XLSX, CSV, JSON, or PDF summaries instantly.
              </p>
            </div>
            <div className="lg:col-span-7 rounded-xl border border-white/10 bg-white/[0.03] p-6 space-y-4">
              <p className="text-xs font-mono text-neutral-400">Weekly Spending Rhythm (Mon – Sun)</p>
              <div className="h-44 flex items-end justify-between gap-2.5">
                {[
                  { d: 'Mon', v: 46 },
                  { d: 'Tue', v: 78 },
                  { d: 'Wed', v: 58 },
                  { d: 'Thu', v: 92 },
                  { d: 'Fri', v: 64 },
                  { d: 'Sat', v: 38 },
                  { d: 'Sun', v: 51 },
                ].map((b, i) => (
                  <div key={b.d} className="flex-1 h-full flex flex-col justify-end items-center gap-2">
                    <div
                      className="w-full rounded-t-lg"
                      style={{ height: `${b.v}%`, backgroundColor: getCategoricalColor(i) }}
                    />
                    <span className="text-[11px] font-mono text-neutral-400">{b.d}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 8. DASHBOARD & ANALYTICS */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Net Cashflow', value: `${cur}${isIndia ? '1,84,200' : '8,420'}`, delta: '+14.2%', color: '#2563EB' },
                { label: 'Open Invoices', value: `${cur}${isIndia ? '42,500' : '2,180'}`, delta: '3 pending', color: '#D97706' },
                { label: 'Stock Portfolio', value: `${cur}${isIndia ? '9,12,400' : '46,850'}`, delta: '+2.4% today', color: '#0D9488' },
                { label: 'Savings Rate', value: '34.8%', delta: '+3.1 pts', color: '#7C3AED' },
              ].map((k) => (
                <div key={k.label} className="rounded-xl border border-white/10 bg-white/[0.04] p-4 space-y-1.5">
                  <p className="text-[11px] text-neutral-400">{k.label}</p>
                  <p className="text-xl font-mono font-bold tabular-nums text-white">{k.value}</p>
                  <p className="text-[11px] font-mono" style={{ color: k.color }}>{k.delta}</p>
                </div>
              ))}
            </div>
            <div className="h-28 flex items-end justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-4">
              {[38, 62, 50, 84, 68, 92, 58, 76, 48, 88, 64, 79].map((h, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-t-md"
                  style={{ height: `${h}%`, backgroundColor: getCategoricalColor(i) }}
                />
              ))}
            </div>
          </div>
        )}

        {/* 9. GLOBAL MARKETS & EXCHANGES */}
        {activeTab === 'markets' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-[#38BDF8]">Multi-exchange coverage</p>
                <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white">
                  Track US, India, Europe &amp; Asia exchanges live.
                </h3>
              </div>
              <div className="flex gap-1.5">
                {(['US', 'IN', 'EU', 'ASIA'] as const).map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setSelectedExchange(ex)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-mono font-semibold cursor-pointer ${
                      selectedExchange === ex ? 'bg-[#38BDF8] text-[#0A0B0E]' : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {EXCHANGES[selectedExchange].map((idx, i) => (
                <div key={idx.ticker} className="rounded-xl border border-white/10 bg-white/[0.04] p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">{idx.name}</span>
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: getCategoricalColor(i) }} />
                  </div>
                  <p className="text-2xl font-mono font-bold tabular-nums text-white">{idx.price}</p>
                  <p className={`text-xs font-mono font-semibold ${idx.pos ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {idx.delta} · {idx.ticker}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 10. STOCK TRACKING */}
        {activeTab === 'stocks' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-6 space-y-2.5">
              {SAMPLE_STOCKS.map((st, idx) => (
                <button
                  key={st.ticker}
                  type="button"
                  onClick={() => setSelectedStockIdx(idx)}
                  className={`w-full rounded-xl border px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer ${
                    idx === selectedStockIdx
                      ? 'border-white/40 bg-white/[0.1]'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: getCategoricalColor(idx) }} />
                    <div>
                      <p className="text-sm font-bold text-white">{st.ticker}</p>
                      <p className="text-[11px] text-neutral-400">{st.name} · {st.exchange}</p>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className="text-sm font-bold text-white">{st.price}</p>
                    <p className="text-[11px] text-emerald-400">{st.change}</p>
                  </div>
                </button>
              ))}
            </div>
            <div className="lg:col-span-6 rounded-xl border border-white/10 bg-white/[0.04] p-6 space-y-4">
              <p className="text-xs font-mono text-neutral-400">{activeStock.exchange} · LIVE TRACKER</p>
              <p className="font-display text-3xl font-bold text-white">{activeStock.ticker} — {activeStock.price}</p>
              <p className="text-sm text-neutral-300">
                Connect reference balances from Zerodha, Groww, Upstox, Robinhood, Fidelity, or Charles Schwab alongside watchlists and daily outflows.
              </p>
              <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${activeStock.weight}%`, backgroundColor: getCategoricalColor(selectedStockIdx) }}
                />
              </div>
            </div>
          </div>
        )}

        {/* 11. MARKET & FINANCIAL NEWS */}
        {activeTab === 'news' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-2xl font-semibold tracking-tight text-white">
                Global Market &amp; News Wire
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {['All', 'Macro', 'Equities', 'Fintech', 'Commodities'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedNewsTag(tag)}
                    className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      selectedNewsTag === tag ? 'bg-[#F97316] text-white' : 'bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredNews.map((item, i) => (
                <div key={item.title} className="rounded-xl border border-white/10 bg-white/[0.04] p-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span style={{ color: getCategoricalColor(i + 2) }}>{item.tag}</span>
                    <span className="text-neutral-500">{item.time}</span>
                  </div>
                  <p className="text-sm font-medium text-white leading-snug">{item.title}</p>
                  <p className="text-[11px] text-neutral-400">{item.source}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default LivePreviewConsole;
