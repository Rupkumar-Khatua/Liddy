import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Invoice } from '../../types';
import { computeInvoiceAnalytics } from '../../utils/financialAnalytics';
import { CATEGORICAL_CHART_PALETTE, getCategoricalColor } from '../../utils/chartPalette';

interface InvoiceAnalyticsSuiteProps {
  invoices: Invoice[];
  currencySymbol?: string;
  formatAmount: (value: number) => string;
  onFilterByStatus?: (status: 'ALL' | 'UNPAID' | 'PAID') => void;
}

function formatCompactAxis(val: number, symbol: string): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${symbol}${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${symbol}${(val / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${symbol}${Math.round(val)}`;
}

const AGING_COLORS: Record<string, string> = {
  current: '#0D9488', // Emerald Teal — Current
  '1_30': '#D97706',  // Warm Amber — 1–30 days
  '31_60': '#EA580C', // Burnt Orange — 31–60 days
  '60_plus': '#E11D48', // Coral Rose — 60+ days
};

export const InvoiceAnalyticsSuite: React.FC<InvoiceAnalyticsSuiteProps> = ({
  invoices,
  currencySymbol = '',
  formatAmount,
  onFilterByStatus,
}) => {
  const analytics = useMemo(
    () => computeInvoiceAnalytics(invoices, formatAmount),
    [invoices, formatAmount]
  );

  if (invoices.length === 0) {
    return null;
  }

  return (
    <section className="no-print space-y-4" data-non-essential="true">
      {/* Receivables Health Header */}
      <div className="bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Collection Rate
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
              {Math.round(analytics.collectionRatePct)}%
            </p>
            <div className="w-full h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0F766E] dark:bg-[#2DD4BF] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, analytics.collectionRatePct))}%` }}
              />
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Avg Days to Pay (DSO)
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
              {analytics.avgDaysToPay !== null ? `${Math.round(analytics.avgDaysToPay)}d` : '—'}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {analytics.avgDaysToPay !== null
                ? `Across ${analytics.paidCount} paid ${analytics.paidCount === 1 ? 'bill' : 'bills'}`
                : 'Updates as bills are settled'}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Open Receivables
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatAmount(analytics.totalOpen)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {analytics.openCount} unpaid &middot; Avg {formatAmount(analytics.avgInvoiceValue)}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Overdue Exposure
            </p>
            <p
              className={`text-xl sm:text-2xl font-mono font-bold tabular-nums ${
                analytics.overdueCount > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {formatAmount(analytics.totalOverdue)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {analytics.overdueCount === 0
                ? 'All open bills are current'
                : `${analytics.overdueCount} past due date`}
            </p>
          </div>
        </div>

        <p className="pt-4 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
          <span className="font-semibold text-neutral-950 dark:text-white">Insight: </span>
          {analytics.insight}
        </p>
      </div>

      {/* AR Aging + Invoiced vs Collected Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* AR Aging Buckets */}
        <div className="lg:col-span-5 bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-display font-bold text-neutral-950 dark:text-white">
                Receivables Aging
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Open invoice balances grouped by days past due.
              </p>
            </div>
            {onFilterByStatus && analytics.openCount > 0 && (
              <button
                type="button"
                onClick={() => onFilterByStatus('UNPAID')}
                className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer shrink-0"
              >
                View pending
              </button>
            )}
          </div>

          <div className="w-full h-[210px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={analytics.agingBuckets} margin={{ top: 8, right: 8, left: 0, bottom: 2 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={(v) => formatCompactAxis(Number(v) || 0, currencySymbol)}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const b = payload[0]?.payload as (typeof analytics.agingBuckets)[number];
                    return (
                      <div className="rounded-xl bg-neutral-950 text-white border border-white/10 px-3 py-2 text-xs space-y-1">
                        <p className="font-semibold">{b.label}</p>
                        <p className="font-mono font-bold tabular-nums">{formatAmount(b.amount)}</p>
                        <p className="text-[11px] text-neutral-400">
                          {b.count} {b.count === 1 ? 'invoice' : 'invoices'}
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="amount"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  className="cursor-pointer"
                  onClick={() => onFilterByStatus?.('UNPAID')}
                >
                  {analytics.agingBuckets.map((b) => (
                    <Cell key={b.id} fill={AGING_COLORS[b.id] || '#64748B'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Monthly Invoiced vs Collected */}
        <div className="lg:col-span-7 bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-display font-bold text-neutral-950 dark:text-white">
                Invoiced vs. Collected
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Monthly billing volume compared against settled cash receipts.
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
              <span className="inline-flex items-center gap-0.5">
                {CATEGORICAL_CHART_PALETTE.slice(0, 4).map((c) => (
                  <span key={c} className="w-2 h-2 rounded-xs" style={{ backgroundColor: c }} />
                ))}
              </span>
              Distinct per bar (left: Invoiced, right: Collected)
            </div>
          </div>

          <div className="w-full h-[210px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={analytics.monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 2 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={(v) => formatCompactAxis(Number(v) || 0, currencySymbol)}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0]?.payload as (typeof analytics.monthlySeries)[number];
                    const idx = analytics.monthlySeries.findIndex((m) => m.label === p.label);
                    const invColor = getCategoricalColor(Math.max(0, idx) * 2);
                    const colColor = getCategoricalColor(Math.max(0, idx) * 2 + 1);
                    return (
                      <div className="rounded-xl bg-neutral-950 text-white border border-white/10 px-3 py-2 text-xs font-mono tabular-nums space-y-1">
                        <p className="font-sans font-semibold text-neutral-200">{p.label}</p>
                        <div className="flex items-center justify-between gap-4">
                          <span className="inline-flex items-center gap-1.5 text-neutral-300">
                            <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: invColor }} />
                            Invoiced
                          </span>
                          <span className="font-bold" style={{ color: invColor }}>{formatAmount(p.invoiced)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="inline-flex items-center gap-1.5 text-neutral-300">
                            <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: colColor }} />
                            Collected
                          </span>
                          <span className="font-bold" style={{ color: colColor }}>{formatAmount(p.collected)}</span>
                        </div>
                        <div className="flex justify-between gap-4 pt-1 border-t border-white/10">
                          <span className="text-neutral-400">Open</span>
                          <span className="text-amber-300 font-semibold">{formatAmount(p.outstanding)}</span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="invoiced" radius={[6, 6, 0, 0]} maxBarSize={26}>
                  {analytics.monthlySeries.map((entry, idx) => (
                    <Cell key={`inv-${entry.label}-${idx}`} fill={getCategoricalColor(idx * 2)} />
                  ))}
                </Bar>
                <Bar dataKey="collected" radius={[6, 6, 0, 0]} maxBarSize={26}>
                  {analytics.monthlySeries.map((entry, idx) => (
                    <Cell key={`col-${entry.label}-${idx}`} fill={getCategoricalColor(idx * 2 + 1)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Client Concentration Strip (shown when clients exist) */}
      {analytics.topClients.length > 0 && (
        <div className="bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-3">
          <h3 className="text-sm font-display font-bold text-neutral-950 dark:text-white">
            Client Billing Concentration
          </h3>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
            {analytics.topClients.map((c) => (
              <div key={c.client} className="py-2.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-semibold text-neutral-900 dark:text-white truncate">{c.client}</p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {c.invoiceCount} {c.invoiceCount === 1 ? 'invoice' : 'invoices'} &middot; Total billed {formatAmount(c.totalBilled)}
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <p className={`font-bold ${c.openAmount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {c.openAmount > 0 ? `${formatAmount(c.openAmount)} open` : 'Settled'}
                  </p>
                  {c.openAmount > 0 && (
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {Math.round(c.shareOfOpenPct)}% of open AR
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default InvoiceAnalyticsSuite;
