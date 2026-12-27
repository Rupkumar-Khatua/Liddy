import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Transaction } from '../../types';
import { computeVelocityAnalytics, VelocityTimeframe } from '../../utils/financialAnalytics';
import { CATEGORICAL_CHART_PALETTE, getCategoricalColor } from '../../utils/chartPalette';

interface OutflowVelocityCardProps {
  transactions: Transaction[];
  currencySymbol: string;
  formatAmount: (value: number) => string;
  onLogFirstExpense?: () => void;
  compact?: boolean;
  title?: string;
}

function formatCompactAxis(val: number, symbol: string): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${symbol}${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${symbol}${(val / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${symbol}${Math.round(val)}`;
}

export const OutflowVelocityCard: React.FC<OutflowVelocityCardProps> = ({
  transactions,
  currencySymbol,
  formatAmount,
  onLogFirstExpense,
  compact = false,
  title = 'Spending & Outflow Velocity',
}) => {
  const [timeframe, setTimeframe] = useState<VelocityTimeframe>('daily');
  const [mode, setMode] = useState<'period' | 'cumulative'>('period');

  const analytics = useMemo(
    () => computeVelocityAnalytics(transactions, timeframe, formatAmount),
    [transactions, timeframe, formatAmount]
  );

  const unitLabel = timeframe === 'daily' ? 'day' : timeframe === 'weekly' ? 'week' : 'month';

  return (
    <div
      className={`bg-white dark:bg-neutral-900/85 border border-neutral-200/80 dark:border-neutral-800 rounded-[24px] flex flex-col justify-between ${
        compact ? 'p-5 sm:p-6' : 'p-6 sm:p-7'
      }`}
    >
      {/* Header + Controls */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-lg font-display font-bold tracking-tight text-neutral-950 dark:text-white">
            {title}
          </h3>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 max-w-xl leading-relaxed">
            {analytics.insight}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Period / Cumulative Mode */}
          <div className="inline-flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg">
            {(['period', 'cumulative'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === m
                    ? 'bg-white dark:bg-neutral-700 text-neutral-950 dark:text-white shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
                }`}
              >
                {m === 'period' ? 'Period' : 'Cumulative'}
              </button>
            ))}
          </div>

          {/* Timeframe Buckets */}
          <div className="inline-flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg">
            {(['daily', 'weekly', 'monthly'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                  timeframe === tf
                    ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact Headline Metrics Strip */}
      {analytics.series.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-4 border-t border-neutral-100 dark:border-neutral-800/90">
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Window Total</p>
            <p className="text-base sm:text-lg font-mono font-bold tabular-nums text-neutral-950 dark:text-white mt-0.5">
              {formatAmount(analytics.total)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 capitalize">Avg / {unitLabel}</p>
            <p className="text-base sm:text-lg font-mono font-bold tabular-nums text-neutral-950 dark:text-white mt-0.5">
              {formatAmount(analytics.averagePerBucket)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 capitalize">Peak {unitLabel}</p>
            <p className="text-base sm:text-lg font-mono font-bold tabular-nums text-[#0F766E] dark:text-[#2DD4BF] mt-0.5">
              {analytics.peakBucket ? formatAmount(analytics.peakBucket.amount) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Pace vs Avg</p>
            {analytics.trendDeltaPct !== null ? (
              <p
                className={`text-base sm:text-lg font-mono font-bold tabular-nums mt-0.5 ${
                  analytics.trendDeltaPct > 10
                    ? 'text-red-600 dark:text-red-400'
                    : analytics.trendDeltaPct < -5
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-neutral-800 dark:text-neutral-200'
                }`}
              >
                {analytics.trendDeltaPct > 0 ? '+' : ''}
                {Math.round(analytics.trendDeltaPct)}%
              </p>
            ) : (
              <p className="text-sm font-medium text-neutral-400 mt-1">Need 2+ periods</p>
            )}
          </div>
        </div>
      )}

      {/* Main Chart Viewport */}
      <div className={`w-full mt-5 ${compact ? 'h-[240px]' : 'h-[270px]'} flex items-center justify-center`}>
        {analytics.series.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <ComposedChart data={analytics.series} margin={{ top: 10, right: 12, left: 0, bottom: 2 }}>
              <defs>
                <linearGradient id="liddyCumulativeFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1D4ED8" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#1D4ED8" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={18}
              />
              <YAxis
                tickFormatter={(v) => formatCompactAxis(Number(v) || 0, currencySymbol)}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const pt = payload[0]?.payload as (typeof analytics.series)[number];
                  if (!pt) return null;
                  const barIdx = analytics.series.findIndex((s) => (s.fullLabel || s.label) === (pt.fullLabel || pt.label));
                  const barColor = getCategoricalColor(Math.max(0, barIdx));
                  return (
                    <div className="rounded-xl bg-neutral-950 text-white border border-white/10 px-3.5 py-2.5 shadow-xl text-xs space-y-1.5">
                      <p className="font-semibold text-neutral-200">{pt.fullLabel}</p>
                      <div className="space-y-1 font-mono tabular-nums">
                        <div className="flex items-center justify-between gap-5">
                          <span className="inline-flex items-center gap-1.5 text-neutral-400">
                            <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: barColor }} />
                            Spend
                          </span>
                          <span className="font-bold" style={{ color: barColor }}>{formatAmount(pt.amount)}</span>
                        </div>
                        {mode === 'period' ? (
                          <div className="flex items-center justify-between gap-5">
                            <span className="text-neutral-400">3-pt Rolling Avg</span>
                            <span className="font-semibold text-[#60A5FA]">{formatAmount(pt.movingAvg)}</span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-5">
                            <span className="text-neutral-400">Cumulative</span>
                            <span className="font-semibold text-[#60A5FA]">{formatAmount(pt.cumulative)}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-5 pt-1 border-t border-white/10 text-[11px] text-neutral-400">
                          <span>Entries</span>
                          <span>{pt.count}</span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
              {mode === 'period' ? (
                <>
                  <ReferenceLine
                    y={analytics.averagePerBucket}
                    stroke="#64748B"
                    strokeDasharray="4 4"
                    strokeOpacity={0.7}
                  />
                  <Bar
                    dataKey="amount"
                    fillOpacity={0.92}
                    radius={[6, 6, 0, 0]}
                    maxBarSize={36}
                  >
                    {analytics.series.map((pt, idx) => (
                      <Cell key={pt.fullLabel || pt.label || idx} fill={getCategoricalColor(idx)} />
                    ))}
                  </Bar>
                  {analytics.series.length >= 2 && (
                    <Line
                      type="monotone"
                      dataKey="movingAvg"
                      stroke="#2563EB"
                      strokeWidth={2.2}
                      dot={false}
                      activeDot={{ r: 4, fill: '#2563EB', strokeWidth: 0 }}
                    />
                  )}
                </>
              ) : (
                <Area
                  type="monotone"
                  dataKey="cumulative"
                  stroke="#1D4ED8"
                  strokeWidth={2.5}
                  fill="url(#liddyCumulativeFill)"
                  dot={{ r: 2.5, fill: '#1D4ED8', strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: '#1D4ED8', strokeWidth: 0 }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <div className="text-center py-8 px-6 max-w-sm space-y-3">
            <h4 className="font-bold text-neutral-900 dark:text-white text-sm">
              Ready for Your First Entry
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Add your first daily expense to plot real outflow velocity, rolling averages, and baseline comparisons.
            </p>
            {onLogFirstExpense && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onLogFirstExpense}
                  className="px-4 py-2 bg-neutral-950 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-950 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Log First Expense &rarr;
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quiet Legend */}
      {analytics.series.length > 0 && (
        <div className="mt-3 pt-3 border-t border-neutral-100 dark:border-neutral-800/80 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          {mode === 'period' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex items-center gap-0.5">
                  {CATEGORICAL_CHART_PALETTE.slice(0, 4).map((c) => (
                    <span key={c} className="w-2 h-2 rounded-xs" style={{ backgroundColor: c }} />
                  ))}
                </span>
                Actual outflow (distinct per period)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 bg-[#2563EB]" />
                3-period rolling avg
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0 border-t border-dashed border-slate-500" />
                Overall baseline ({formatAmount(analytics.averagePerBucket)})
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-0.5 bg-[#1D4ED8]" />
              Running cumulative outflow across active {unitLabel}s
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default OutflowVelocityCard;
