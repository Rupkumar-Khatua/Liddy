import { Invoice, Transaction } from '../types';

export type VelocityTimeframe = 'daily' | 'weekly' | 'monthly';

export interface VelocityPoint {
  key: string;
  label: string;
  fullLabel: string;
  amount: number;
  count: number;
  movingAvg: number;
  cumulative: number;
  isPeak: boolean;
}

export interface VelocityAnalytics {
  series: VelocityPoint[];
  total: number;
  averagePerBucket: number;
  medianPerBucket: number;
  stdDev: number;
  trendDeltaPct: number | null;
  peakBucket: VelocityPoint | null;
  insight: string;
}

export interface CategoryParetoItem {
  name: string;
  amount: number;
  sharePct: number;
  cumulativePct: number;
  count: number;
  avgTicket: number;
  inTop80: boolean;
}

export interface MethodMixItem {
  method: string;
  label: string;
  amount: number;
  sharePct: number;
  count: number;
}

export interface WeekdayRhythmItem {
  day: string;
  amount: number;
  count: number;
  avgPerEntry: number;
  isPeak: boolean;
}

export interface OutlierEntry {
  transaction: Transaction;
  reason: string;
  ratioToMedian: number;
}

export interface ExpenseAnalyticsSummary {
  total: number;
  count: number;
  mean: number;
  median: number;
  largest: Transaction | null;
  activeDays: number;
  dailyBurnRate: number;
  categories: CategoryParetoItem[];
  methods: MethodMixItem[];
  weekdays: WeekdayRhythmItem[];
  outliers: OutlierEntry[];
  top80CategoryCount: number;
  peakWeekday: string | null;
  insight: string;
}

export interface AgingBucket {
  id: 'current' | '1_30' | '31_60' | '60_plus';
  label: string;
  shortLabel: string;
  amount: number;
  count: number;
  filterKey: 'CURRENT' | 'OVERDUE';
}

export interface MonthlyInvoicePoint {
  key: string;
  label: string;
  invoiced: number;
  collected: number;
  outstanding: number;
}

export interface ClientExposureItem {
  client: string;
  openAmount: number;
  totalBilled: number;
  invoiceCount: number;
  openCount: number;
  shareOfOpenPct: number;
}

export interface InvoiceAnalyticsSummary {
  totalInvoiced: number;
  totalCollected: number;
  totalOpen: number;
  totalOverdue: number;
  overdueCount: number;
  openCount: number;
  paidCount: number;
  collectionRatePct: number;
  avgDaysToPay: number | null;
  avgInvoiceValue: number;
  agingBuckets: AgingBucket[];
  monthlySeries: MonthlyInvoicePoint[];
  topClients: ClientExposureItem[];
  insight: string;
}

const MS_PER_DAY = 86_400_000;

function parseIsoDay(raw?: string): Date | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]) - 1;
    const d = Number(match[3]);
    const dt = new Date(y, m, d);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function toDayKey(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfIsoWeek(dt: Date): Date {
  const copy = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const day = (copy.getDay() + 6) % 7; // Monday = 0
  copy.setDate(copy.getDate() - day);
  return copy;
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function computeQuantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function computeStdDev(values: number[], mean: number): number {
  if (values.length < 2) return 0;
  const variance = values.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / values.length;
  return Math.sqrt(variance);
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function formatMethodLabel(method: string): string {
  const upper = String(method || 'OTHER').toUpperCase();
  if (upper === 'SCAN_RECEIPT') return 'Bill OCR';
  if (upper === 'PAYPAL') return 'PayPal';
  if (upper === 'UPI') return 'UPI';
  if (upper === 'CARD') return 'Card';
  if (upper === 'CASH') return 'Cash';
  return upper.charAt(0) + upper.slice(1).toLowerCase();
}

export function computeVelocityAnalytics(
  transactions: Transaction[],
  timeframe: VelocityTimeframe,
  formatShortMoney: (val: number) => string
): VelocityAnalytics {
  if (transactions.length === 0) {
    return {
      series: [],
      total: 0,
      averagePerBucket: 0,
      medianPerBucket: 0,
      stdDev: 0,
      trendDeltaPct: null,
      peakBucket: null,
      insight: 'Log your first expense to plot real chronological outflow velocity and rolling averages.',
    };
  }

  const bucketMap = new Map<string, { sortTime: number; label: string; fullLabel: string; amount: number; count: number }>();

  transactions.forEach((tx) => {
    const amount = Number(tx.amount) || 0;
    if (amount <= 0) return;
    const dt = parseIsoDay(tx.date);
    if (!dt) return;

    let key = '';
    let label = '';
    let fullLabel = '';
    let sortTime = 0;

    if (timeframe === 'daily') {
      key = toDayKey(dt);
      label = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      fullLabel = dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      sortTime = dt.getTime();
    } else if (timeframe === 'weekly') {
      const monday = startOfIsoWeek(dt);
      const sunday = new Date(monday.getTime() + 6 * MS_PER_DAY);
      key = toDayKey(monday);
      label = `Wk ${monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
      fullLabel = `${monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${sunday.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
      sortTime = monday.getTime();
    } else {
      key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      label = dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      fullLabel = dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      sortTime = new Date(dt.getFullYear(), dt.getMonth(), 1).getTime();
    }

    const existing = bucketMap.get(key);
    if (existing) {
      existing.amount += amount;
      existing.count += 1;
    } else {
      bucketMap.set(key, { sortTime, label, fullLabel, amount, count: 1 });
    }
  });

  const sorted = Array.from(bucketMap.entries())
    .sort((a, b) => a[1].sortTime - b[1].sortTime)
    .map(([key, val]) => ({ key, ...val }));

  // Keep a crisp, readable window for daily charts while preserving full accuracy
  const trimmed =
    timeframe === 'daily' && sorted.length > 21 ? sorted.slice(sorted.length - 21) : sorted;

  const total = round2(trimmed.reduce((s, p) => s + p.amount, 0));
  const amounts = trimmed.map((p) => p.amount);
  const averagePerBucket = trimmed.length > 0 ? round2(total / trimmed.length) : 0;
  const medianPerBucket = round2(computeMedian(amounts));
  const stdDev = round2(computeStdDev(amounts, averagePerBucket));

  let maxVal = -1;
  let peakIdx = -1;
  trimmed.forEach((p, idx) => {
    if (p.amount > maxVal) {
      maxVal = p.amount;
      peakIdx = idx;
    }
  });

  let cumulative = 0;
  const series: VelocityPoint[] = trimmed.map((item, idx) => {
    cumulative += item.amount;
    const windowStart = Math.max(0, idx - 2);
    const slice = trimmed.slice(windowStart, idx + 1);
    const movingAvg = round2(slice.reduce((s, x) => s + x.amount, 0) / slice.length);
    return {
      key: item.key,
      label: item.label,
      fullLabel: item.fullLabel,
      amount: round2(item.amount),
      count: item.count,
      movingAvg,
      cumulative: round2(cumulative),
      isPeak: idx === peakIdx,
    };
  });

  const peakBucket = peakIdx >= 0 ? series[peakIdx] : null;

  // Honest period-over-period delta comparing latest bucket vs trailing prior mean
  let trendDeltaPct: number | null = null;
  if (series.length >= 2) {
    const latest = series[series.length - 1].amount;
    const priorSlice = series.slice(0, -1);
    const priorMean = priorSlice.reduce((s, p) => s + p.amount, 0) / priorSlice.length;
    if (priorMean > 0) {
      trendDeltaPct = round2(((latest - priorMean) / priorMean) * 100);
    }
  }

  const unitLabel = timeframe === 'daily' ? 'day' : timeframe === 'weekly' ? 'week' : 'month';
  let insight = '';
  if (series.length === 1) {
    insight = `Single ${unitLabel} recorded at ${formatShortMoney(total)}. Add entries across more dates to reveal pace and rolling trends.`;
  } else if (trendDeltaPct !== null) {
    const dir = trendDeltaPct > 5 ? 'above' : trendDeltaPct < -5 ? 'below' : 'in line with';
    const pctText = Math.abs(trendDeltaPct) <= 5 ? '' : `${Math.abs(Math.round(trendDeltaPct))}% `;
    const peakText = peakBucket ? ` Peak was ${peakBucket.label} (${formatShortMoney(peakBucket.amount)}).` : '';
    insight = `Latest ${unitLabel} is ${pctText}${dir} your ${formatShortMoney(averagePerBucket)} average.${peakText}`;
  } else {
    insight = `Average outflow is ${formatShortMoney(averagePerBucket)} per ${unitLabel} across ${series.length} active ${unitLabel}s.`;
  }

  return {
    series,
    total,
    averagePerBucket,
    medianPerBucket,
    stdDev,
    trendDeltaPct,
    peakBucket,
    insight,
  };
}

export function computeExpenseAnalytics(
  transactions: Transaction[],
  formatShortMoney: (val: number) => string
): ExpenseAnalyticsSummary {
  if (transactions.length === 0) {
    return {
      total: 0,
      count: 0,
      mean: 0,
      median: 0,
      largest: null,
      activeDays: 0,
      dailyBurnRate: 0,
      categories: [],
      methods: [],
      weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => ({
        day,
        amount: 0,
        count: 0,
        avgPerEntry: 0,
        isPeak: false,
      })),
      outliers: [],
      top80CategoryCount: 0,
      peakWeekday: null,
      insight: 'Record expenses to unlock category concentration, weekday cadence, and unusual purchase alerts.',
    };
  }

  const validTx = transactions.filter((t) => (Number(t.amount) || 0) > 0);
  const amounts = validTx.map((t) => Number(t.amount) || 0);
  const total = round2(amounts.reduce((s, a) => s + a, 0));
  const count = validTx.length;
  const mean = count > 0 ? round2(total / count) : 0;
  const median = round2(computeMedian(amounts));

  let largest: Transaction | null = null;
  validTx.forEach((t) => {
    if (!largest || (Number(t.amount) || 0) > (Number(largest.amount) || 0)) {
      largest = t;
    }
  });

  // Active day span for true burn rate
  const dateTimestamps = validTx
    .map((t) => parseIsoDay(t.date)?.getTime() ?? null)
    .filter((v): v is number => v !== null);
  const uniqueDays = new Set(validTx.map((t) => String(t.date || '').slice(0, 10)).filter(Boolean));
  const activeDays = Math.max(1, uniqueDays.size);
  let spanDays = activeDays;
  if (dateTimestamps.length >= 2) {
    const minTs = Math.min(...dateTimestamps);
    const maxTs = Math.max(...dateTimestamps);
    spanDays = Math.max(1, Math.round((maxTs - minTs) / MS_PER_DAY) + 1);
  }
  const dailyBurnRate = round2(total / spanDays);

  // Category Pareto (80/20 concentration)
  const catMap = new Map<string, { amount: number; count: number }>();
  validTx.forEach((t) => {
    const name = (t.category || 'General').trim() || 'General';
    const cur = catMap.get(name) || { amount: 0, count: 0 };
    cur.amount += Number(t.amount) || 0;
    cur.count += 1;
    catMap.set(name, cur);
  });

  let runningPct = 0;
  let crossed80 = false;
  let top80CategoryCount = 0;
  const categories: CategoryParetoItem[] = Array.from(catMap.entries())
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([name, stats]) => {
      const sharePct = total > 0 ? round2((stats.amount / total) * 100) : 0;
      const inTop80 = !crossed80;
      if (inTop80) top80CategoryCount += 1;
      runningPct = Math.min(100, round2(runningPct + sharePct));
      if (runningPct >= 80) crossed80 = true;
      return {
        name,
        amount: round2(stats.amount),
        sharePct,
        cumulativePct: runningPct,
        count: stats.count,
        avgTicket: stats.count > 0 ? round2(stats.amount / stats.count) : 0,
        inTop80,
      };
    });

  // Payment method mix
  const methodMap = new Map<string, { amount: number; count: number }>();
  validTx.forEach((t) => {
    const key = String(t.paymentMethod || 'OTHER').toUpperCase();
    const cur = methodMap.get(key) || { amount: 0, count: 0 };
    cur.amount += Number(t.amount) || 0;
    cur.count += 1;
    methodMap.set(key, cur);
  });
  const methods: MethodMixItem[] = Array.from(methodMap.entries())
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([method, stats]) => ({
      method,
      label: formatMethodLabel(method),
      amount: round2(stats.amount),
      sharePct: total > 0 ? round2((stats.amount / total) * 100) : 0,
      count: stats.count,
    }));

  // Weekday cadence (Mon → Sun)
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dayTotals = dayNames.map(() => ({ amount: 0, count: 0 }));
  validTx.forEach((t) => {
    const dt = parseIsoDay(t.date);
    if (!dt) return;
    const idx = (dt.getDay() + 6) % 7;
    dayTotals[idx].amount += Number(t.amount) || 0;
    dayTotals[idx].count += 1;
  });
  let peakDayIdx = -1;
  let peakDayAmt = 0;
  dayTotals.forEach((d, idx) => {
    if (d.amount > peakDayAmt) {
      peakDayAmt = d.amount;
      peakDayIdx = idx;
    }
  });
  const weekdays: WeekdayRhythmItem[] = dayNames.map((day, idx) => ({
    day,
    amount: round2(dayTotals[idx].amount),
    count: dayTotals[idx].count,
    avgPerEntry: dayTotals[idx].count > 0 ? round2(dayTotals[idx].amount / dayTotals[idx].count) : 0,
    isPeak: idx === peakDayIdx && peakDayAmt > 0,
  }));
  const peakWeekday = peakDayIdx >= 0 ? dayNames[peakDayIdx] : null;

  // Statistical Outlier Detection (IQR fence when n >= 5; graceful empty on tiny samples)
  const outliers: OutlierEntry[] = [];
  if (validTx.length >= 5 && median > 0) {
    const sortedAmts = [...amounts].sort((a, b) => a - b);
    const q1 = computeQuantile(sortedAmts, 0.25);
    const q3 = computeQuantile(sortedAmts, 0.75);
    const iqr = q3 - q1;
    const upperFence = iqr > 0 ? q3 + 1.5 * iqr : median * 2.75;

    validTx
      .filter((t) => (Number(t.amount) || 0) > upperFence && (Number(t.amount) || 0) >= median * 1.8)
      .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))
      .slice(0, 5)
      .forEach((t) => {
        const amt = Number(t.amount) || 0;
        const ratio = round2(amt / median);
        outliers.push({
          transaction: t,
          ratioToMedian: ratio,
          reason: `${ratio.toFixed(1)}× your typical purchase (${formatShortMoney(median)})`,
        });
      });
  }

  // Plain-English Executive Insight
  let insight = '';
  if (categories.length > 0) {
    const top = categories[0];
    const skewNote =
      mean > median * 1.35 && count >= 4
        ? ` Average (${formatShortMoney(mean)}) sits above your typical purchase (${formatShortMoney(median)}) due to a few larger entries.`
        : '';
    const outlierNote =
      outliers.length > 0
        ? ` ${outliers.length} unusually large ${outliers.length === 1 ? 'entry is' : 'entries are'} flagged for quick review.`
        : '';
    insight = `${top.name} leads at ${Math.round(top.sharePct)}% of total spend (${formatShortMoney(top.amount)}).${skewNote}${outlierNote}`;
  } else {
    insight = 'Add daily expenses to generate instant spending intelligence.';
  }

  return {
    total,
    count,
    mean,
    median,
    largest,
    activeDays,
    dailyBurnRate,
    categories,
    methods,
    weekdays,
    outliers,
    top80CategoryCount,
    peakWeekday,
    insight,
  };
}

export function computeInvoiceAnalytics(
  invoices: Invoice[],
  formatShortMoney: (val: number) => string
): InvoiceAnalyticsSummary {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (invoices.length === 0) {
    return {
      totalInvoiced: 0,
      totalCollected: 0,
      totalOpen: 0,
      totalOverdue: 0,
      overdueCount: 0,
      openCount: 0,
      paidCount: 0,
      collectionRatePct: 0,
      avgDaysToPay: null,
      avgInvoiceValue: 0,
      agingBuckets: [
        { id: 'current', label: 'Current / Not Due', shortLabel: 'Current', amount: 0, count: 0, filterKey: 'CURRENT' },
        { id: '1_30', label: '1–30 Days Overdue', shortLabel: '1–30d', amount: 0, count: 0, filterKey: 'OVERDUE' },
        { id: '31_60', label: '31–60 Days Overdue', shortLabel: '31–60d', amount: 0, count: 0, filterKey: 'OVERDUE' },
        { id: '60_plus', label: '60+ Days Overdue', shortLabel: '60+d', amount: 0, count: 0, filterKey: 'OVERDUE' },
      ],
      monthlySeries: [],
      topClients: [],
      insight: 'Issue or scan your first invoice to track collection rate, aging risk, and average days to pay.',
    };
  }

  let totalInvoiced = 0;
  let totalCollected = 0;
  let totalOpen = 0;
  let totalOverdue = 0;
  let overdueCount = 0;
  let openCount = 0;
  let paidCount = 0;
  const daysToPayList: number[] = [];

  const agingMap: Record<AgingBucket['id'], AgingBucket> = {
    current: { id: 'current', label: 'Current / Not Due', shortLabel: 'Current', amount: 0, count: 0, filterKey: 'CURRENT' },
    '1_30': { id: '1_30', label: '1–30 Days Overdue', shortLabel: '1–30d', amount: 0, count: 0, filterKey: 'OVERDUE' },
    '31_60': { id: '31_60', label: '31–60 Days Overdue', shortLabel: '31–60d', amount: 0, count: 0, filterKey: 'OVERDUE' },
    '60_plus': { id: '60_plus', label: '60+ Days Overdue', shortLabel: '60+d', amount: 0, count: 0, filterKey: 'OVERDUE' },
  };

  const monthMap = new Map<string, { sortTime: number; label: string; invoiced: number; collected: number; outstanding: number }>();
  const clientMap = new Map<string, { openAmount: number; totalBilled: number; invoiceCount: number; openCount: number }>();

  invoices.forEach((inv) => {
    const amt = Number(inv.grandTotal) || 0;
    const isPaid = inv.paymentStatus === 'paid';
    totalInvoiced += amt;

    if (isPaid) {
      totalCollected += amt;
      paidCount += 1;
      const issuedDt = parseIsoDay(inv.date);
      const paidDt = parseIsoDay(inv.paidAt);
      if (issuedDt && paidDt) {
        const diffDays = Math.max(0, Math.round((paidDt.getTime() - issuedDt.getTime()) / MS_PER_DAY));
        if (diffDays <= 365) daysToPayList.push(diffDays);
      }
    } else {
      totalOpen += amt;
      openCount += 1;
      const dueDt = parseIsoDay(inv.dueDate || inv.date);
      let daysPastDue = 0;
      if (dueDt) {
        daysPastDue = Math.floor((today.getTime() - dueDt.getTime()) / MS_PER_DAY);
      }
      if (daysPastDue <= 0) {
        agingMap.current.amount += amt;
        agingMap.current.count += 1;
      } else if (daysPastDue <= 30) {
        agingMap['1_30'].amount += amt;
        agingMap['1_30'].count += 1;
        totalOverdue += amt;
        overdueCount += 1;
      } else if (daysPastDue <= 60) {
        agingMap['31_60'].amount += amt;
        agingMap['31_60'].count += 1;
        totalOverdue += amt;
        overdueCount += 1;
      } else {
        agingMap['60_plus'].amount += amt;
        agingMap['60_plus'].count += 1;
        totalOverdue += amt;
        overdueCount += 1;
      }
    }

    const issued = parseIsoDay(inv.date);
    if (issued) {
      const mKey = `${issued.getFullYear()}-${String(issued.getMonth() + 1).padStart(2, '0')}`;
      const existing = monthMap.get(mKey) || {
        sortTime: new Date(issued.getFullYear(), issued.getMonth(), 1).getTime(),
        label: issued.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
        invoiced: 0,
        collected: 0,
        outstanding: 0,
      };
      existing.invoiced += amt;
      if (isPaid) existing.collected += amt;
      else existing.outstanding += amt;
      monthMap.set(mKey, existing);
    }

    const clientName = (inv.clientName || 'Unnamed Client').trim() || 'Unnamed Client';
    const cEntry = clientMap.get(clientName) || { openAmount: 0, totalBilled: 0, invoiceCount: 0, openCount: 0 };
    cEntry.totalBilled += amt;
    cEntry.invoiceCount += 1;
    if (!isPaid) {
      cEntry.openAmount += amt;
      cEntry.openCount += 1;
    }
    clientMap.set(clientName, cEntry);
  });

  const collectionRatePct = totalInvoiced > 0 ? round2((totalCollected / totalInvoiced) * 100) : 0;
  const avgDaysToPay =
    daysToPayList.length > 0
      ? round2(daysToPayList.reduce((s, d) => s + d, 0) / daysToPayList.length)
      : null;
  const avgInvoiceValue = invoices.length > 0 ? round2(totalInvoiced / invoices.length) : 0;

  const agingBuckets: AgingBucket[] = (['current', '1_30', '31_60', '60_plus'] as const).map((id) => ({
    ...agingMap[id],
    amount: round2(agingMap[id].amount),
  }));

  const monthlySeries: MonthlyInvoicePoint[] = Array.from(monthMap.entries())
    .sort((a, b) => a[1].sortTime - b[1].sortTime)
    .slice(-8)
    .map(([key, v]) => ({
      key,
      label: v.label,
      invoiced: round2(v.invoiced),
      collected: round2(v.collected),
      outstanding: round2(v.outstanding),
    }));

  const topClients: ClientExposureItem[] = Array.from(clientMap.entries())
    .map(([client, s]) => ({
      client,
      openAmount: round2(s.openAmount),
      totalBilled: round2(s.totalBilled),
      invoiceCount: s.invoiceCount,
      openCount: s.openCount,
      shareOfOpenPct: totalOpen > 0 ? round2((s.openAmount / totalOpen) * 100) : 0,
    }))
    .sort((a, b) => b.openAmount - a.openAmount || b.totalBilled - a.totalBilled)
    .slice(0, 5);

  let insight = '';
  if (overdueCount > 0) {
    insight = `${Math.round(collectionRatePct)}% collected so far. ${overdueCount} overdue ${overdueCount === 1 ? 'invoice totals' : 'invoices total'} ${formatShortMoney(totalOverdue)} — prioritize follow-up on the oldest bucket first.`;
  } else if (openCount > 0) {
    insight = `${Math.round(collectionRatePct)}% collected with zero overdue bills. ${formatShortMoney(totalOpen)} across ${openCount} current ${openCount === 1 ? 'invoice is' : 'invoices are'} on track.`;
  } else {
    insight = `100% of ${invoices.length} ${invoices.length === 1 ? 'invoice is' : 'invoices are'} settled${avgDaysToPay !== null ? ` in an average of ${Math.round(avgDaysToPay)} days` : ''}.`;
  }

  return {
    totalInvoiced: round2(totalInvoiced),
    totalCollected: round2(totalCollected),
    totalOpen: round2(totalOpen),
    totalOverdue: round2(totalOverdue),
    overdueCount,
    openCount,
    paidCount,
    collectionRatePct,
    avgDaysToPay,
    avgInvoiceValue,
    agingBuckets,
    monthlySeries,
    topClients,
    insight,
  };
}
