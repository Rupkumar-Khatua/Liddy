import React, { useMemo, useState } from 'react';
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
import { Transaction } from '../../types';
import { computeExpenseAnalytics } from '../../utils/financialAnalytics';
import { OutflowVelocityCard } from './OutflowVelocityCard';
import {
  CATEGORICAL_CHART_PALETTE,
  WEEKDAY_BAR_COLORS,
  getCategoricalColor,
} from '../../utils/chartPalette';

type ExpenseAnalyticsView = 'velocity' | 'breakdown' | 'rhythm';

interface ExpenseAnalyticsSuiteProps {
  transactions: Transaction[];
  currencySymbol: string;
  formatAmount: (value: number) => string;
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  onInspectTransaction?: (tx: Transaction) => void;
  onOpenAddExpense?: () => void;
}

const METHOD_COLORS = CATEGORICAL_CHART_PALETTE.slice(0, 5);

export const ExpenseAnalyticsSuite: React.FC<ExpenseAnalyticsSuiteProps> = ({
  transactions,
  currencySymbol,
  formatAmount,
  selectedCategory,
  onSelectCategory,
  onInspectTransaction,
  onOpenAddExpense,
}) => {
  const [view, setView] = useState<ExpenseAnalyticsView>('velocity');

  const summary = useMemo(
    () => computeExpenseAnalytics(transactions, formatAmount),
    [transactions, formatAmount]
  );

  if (transactions.length === 0) {
    return null;
  }

  return (
    <section className="space-y-4">
      {/* Executive 4-KPI Summary Bar */}
      <div className="bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Total Outflow
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
              {formatAmount(summary.total)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {summary.count} {summary.count === 1 ? 'entry' : 'entries'} across {summary.activeDays}{' '}
              {summary.activeDays === 1 ? 'day' : 'days'}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Typical Purchase (Median)
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
              {formatAmount(summary.median)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Mean {formatAmount(summary.mean)} per entry
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Daily Burn Rate
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-[#0F766E] dark:text-[#2DD4BF]">
              {formatAmount(summary.dailyBurnRate)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Per calendar day in range
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Largest Single Entry
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
              {summary.largest ? formatAmount(summary.largest.amount) : '—'}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              {summary.largest ? summary.largest.merchant : 'No entries'}
            </p>
          </div>
        </div>

        {/* Plain-English Insight Line + Segmented Analytics View Tabs */}
        <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-2xl">
            <span className="font-semibold text-neutral-950 dark:text-white">Insight: </span>
            {summary.insight}
          </p>

          <div className="inline-flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg self-start shrink-0">
            {([
              { id: 'velocity', label: 'Trends & Velocity' },
              { id: 'breakdown', label: 'Categories & Methods' },
              { id: 'rhythm', label: 'Weekday & Outliers' },
            ] as Array<{ id: ExpenseAnalyticsView; label: string }>).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setView(tab.id)}
                className={`px-3 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  view === tab.id
                    ? 'bg-white dark:bg-neutral-700 text-neutral-950 dark:text-white shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* View 1: Trends & Velocity */}
      {view === 'velocity' && (
        <OutflowVelocityCard
          transactions={transactions}
          currencySymbol={currencySymbol}
          formatAmount={formatAmount}
          onLogFirstExpense={onOpenAddExpense}
          compact
        />
      )}

      {/* View 2: Categories (Pareto 80/20) & Payment Methods */}
      {view === 'breakdown' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Category Pareto Breakdown */}
          <div className="lg:col-span-7 bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold text-neutral-950 dark:text-white">
                  Category Concentration (Pareto)
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Top {summary.top80CategoryCount}{' '}
                  {summary.top80CategoryCount === 1 ? 'category drives' : 'categories drive'} ~80% of your spending. Click any row to filter the ledger.
                </p>
              </div>
              {selectedCategory !== 'All' && (
                <button
                  type="button"
                  onClick={() => onSelectCategory('All')}
                  className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer shrink-0"
                >
                  Clear filter
                </button>
              )}
            </div>

            <div className="space-y-3">
              {summary.categories.slice(0, 8).map((cat, idx) => {
                const isActive = selectedCategory.toLowerCase() === cat.name.toLowerCase();
                const barColor = getCategoricalColor(idx);
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => onSelectCategory(isActive ? 'All' : cat.name)}
                    className={`w-full text-left p-2.5 -mx-2.5 rounded-xl transition-colors cursor-pointer space-y-1.5 ${
                      isActive
                        ? 'bg-blue-50/80 dark:bg-blue-950/30'
                        : 'hover:bg-neutral-50 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: barColor }}
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-neutral-950 dark:text-white truncate">
                          {cat.name}
                        </span>
                        <span className="text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
                          {cat.count} {cat.count === 1 ? 'entry' : 'entries'} &middot; avg {formatAmount(cat.avgTicket)}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2.5 shrink-0 font-mono tabular-nums">
                        <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {Math.round(cat.sharePct)}%
                        </span>
                        <span className="font-bold text-neutral-950 dark:text-white">
                          {formatAmount(cat.amount)}
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(2, cat.sharePct)}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payment Method Split */}
          <div className="lg:col-span-5 bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-5">
            <div>
              <h3 className="text-base font-display font-bold text-neutral-950 dark:text-white">
                Payment Method Mix
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                How outflows are distributed across your rails.
              </p>
            </div>

            {/* Stacked Horizontal Proportion Bar */}
            <div className="w-full h-4 rounded-lg overflow-hidden flex bg-neutral-100 dark:bg-neutral-800">
              {summary.methods.map((m, idx) => (
                <div
                  key={m.method}
                  title={`${m.label}: ${Math.round(m.sharePct)}%`}
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${Math.max(1.5, m.sharePct)}%`,
                    backgroundColor: METHOD_COLORS[idx % METHOD_COLORS.length],
                  }}
                />
              ))}
            </div>

            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {summary.methods.map((m, idx) => (
                <div key={m.method} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: METHOD_COLORS[idx % METHOD_COLORS.length] }}
                    />
                    <span className="font-semibold text-neutral-900 dark:text-white truncate">
                      {m.label}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      ({m.count})
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2.5 font-mono tabular-nums shrink-0">
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {Math.round(m.sharePct)}%
                    </span>
                    <span className="font-bold text-neutral-950 dark:text-white">
                      {formatAmount(m.amount)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* View 3: Weekday Spending Rhythm & Outlier Detection */}
      {view === 'rhythm' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-base font-display font-bold text-neutral-950 dark:text-white">
                Weekday Spending Rhythm
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                {summary.peakWeekday
                  ? `Highest cumulative spending falls on ${summary.peakWeekday}.`
                  : 'Total spend grouped chronologically from Monday through Sunday.'}
              </p>
            </div>
            <div className="w-full h-[220px]">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={summary.weekdays} margin={{ top: 8, right: 8, left: 0, bottom: 2 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={48}
                    tickFormatter={(v) => {
                      const n = Number(v) || 0;
                      return n >= 1000 ? `${currencySymbol}${(n / 1000).toFixed(0)}k` : `${currencySymbol}${Math.round(n)}`;
                    }}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0]?.payload as (typeof summary.weekdays)[number];
                      return (
                        <div className="rounded-xl bg-neutral-950 text-white border border-white/10 px-3 py-2 text-xs font-mono tabular-nums space-y-1">
                          <p className="font-sans font-semibold">{d.day}</p>
                          <p className="text-[#2DD4BF] font-bold">{formatAmount(d.amount)}</p>
                          <p className="text-[11px] text-neutral-400">
                            {d.count} {d.count === 1 ? 'entry' : 'entries'} &middot; avg {formatAmount(d.avgPerEntry)}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={38}>
                    {summary.weekdays.map((w, idx) => (
                      <Cell
                        key={w.day}
                        fill={WEEKDAY_BAR_COLORS[w.day] || getCategoricalColor(idx)}
                        fillOpacity={w.isPeak ? 1 : 0.88}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Unusual / Outlier Transactions */}
          <div className="lg:col-span-5 bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-base font-display font-bold text-neutral-950 dark:text-white">
                Unusual Entries Check
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Automatically flags purchases well above your typical median spend (requires 5+ entries).
              </p>
            </div>

            {summary.count < 5 ? (
              <div className="py-8 text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                Add {5 - summary.count} more {5 - summary.count === 1 ? 'expense' : 'expenses'} to establish a reliable baseline for outlier checks.
              </div>
            ) : summary.outliers.length === 0 ? (
              <div className="py-8 text-xs text-emerald-700 dark:text-emerald-400 font-medium leading-relaxed">
                Spending looks steady. No entries stand significantly above your {formatAmount(summary.median)} typical purchase.
              </div>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {summary.outliers.map(({ transaction, reason }) => (
                  <button
                    key={transaction.id}
                    type="button"
                    onClick={() => onInspectTransaction?.(transaction)}
                    className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-white/[0.04] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-neutral-950 dark:text-white truncate">
                        {transaction.merchant}
                      </p>
                      <p className="text-[11px] text-red-600 dark:text-red-400">{reason}</p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {transaction.category} &middot; {transaction.date}
                      </p>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-xs text-neutral-950 dark:text-white shrink-0">
                      {formatAmount(transaction.amount)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export default ExpenseAnalyticsSuite;
