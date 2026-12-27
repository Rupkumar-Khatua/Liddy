import { PlanTier, InvoiceLineItem, PaymentRegion, BillingCycle, PaymentRail, GeoCurrencyState } from '../types';

export const FREE_FEATURE_TRY_LIMIT = 5;

export interface UsdPlanSpec {
  id: BillingCycle;
  planTier: 'pro' | 'enterprise';
  billingCycle: BillingCycle;
  title: string;
  audience: string;
  priceUsd: number;
  compareAtUsd?: number;
  effectiveMonthlyUsd: number | null;
  savingsUsd: number;
  savingsPct: number;
  periodLabel: string;
  dailyBreakdownLabel: string;
  savingsHeadline?: string;
  isFlagship?: boolean;
  isLifetime?: boolean;
  tagline: string;
  features: string[];
}

export const USD_PLANS: Record<BillingCycle, UsdPlanSpec> = {
  monthly: {
    id: 'monthly',
    planTier: 'pro',
    billingCycle: 'monthly',
    title: 'Plus',
    audience: 'For individual flexibility',
    priceUsd: 15,
    effectiveMonthlyUsd: 15,
    savingsUsd: 0,
    savingsPct: 0,
    periodLabel: '/ month',
    dailyBreakdownLabel: '$0.50 / day',
    tagline: 'Month-to-month access across AI CFO, Vision Studio & Swiss Invoicing with zero long-term lock-in.',
    features: [
      'Unlimited Liddy AI Chat, Autonomous Financial Agent & Live Voice',
      'Unlimited Paper-to-Digital Receipt OCR & 5 Swiss Invoice Templates',
      'Unlimited Vision Mind Maps, HTML Slide Decks & HD Video Rooms',
      '100% ad-free workspace with instant Gmail / PDF receipts',
    ],
  },
  quarterly: {
    id: 'quarterly',
    planTier: 'pro',
    billingCycle: 'quarterly',
    title: 'Growth',
    audience: 'For quarterly planners',
    priceUsd: 39,
    compareAtUsd: 45,
    effectiveMonthlyUsd: 13,
    savingsUsd: 6,
    savingsPct: 13,
    periodLabel: '/ 3 months',
    dailyBreakdownLabel: '$13.00 / mo · $0.43 / day',
    savingsHeadline: 'Save $6 (13% off)',
    tagline: 'Lock in a full quarter of uninterrupted financial modeling and client invoicing below monthly cost.',
    features: [
      'Everything in Plus across 90 continuous days',
      'Unlimited smart client invoicing, receipt OCR & multi-color analytics',
      'Connected MCP workspace connectors & SKILL.md financial workflows',
      '100% ad-free workspace across desktop & mobile sessions',
    ],
  },
  annual: {
    id: 'annual',
    planTier: 'pro',
    billingCycle: 'annual',
    title: 'Apex',
    audience: 'Most popular · Maximum annual value',
    priceUsd: 119,
    compareAtUsd: 180,
    effectiveMonthlyUsd: 9.92,
    savingsUsd: 61,
    savingsPct: 34,
    periodLabel: '/ year',
    dailyBreakdownLabel: '$9.92 / mo · under $0.33 / day',
    savingsHeadline: 'Save $61 (34% off — 4 months free)',
    isFlagship: true,
    tagline: 'Flagship annual rate for power founders and everyday investors — 4 months effectively free.',
    features: [
      'Full 12 months of unlimited AI CFO, Receipt OCR & HTML Slides',
      'Unlimited HD collaborative video rooms & live market streaming',
      'Priority AI failover routing across Gemini, Groq, OpenRouter & Ollama',
      '100% ad-free experience synced across every signed-in device',
    ],
  },
  lifetime: {
    id: 'lifetime',
    planTier: 'enterprise',
    billingCycle: 'lifetime',
    title: 'Enterprise',
    audience: 'For teams, agencies & enterprises',
    priceUsd: 999,
    compareAtUsd: 1800,
    effectiveMonthlyUsd: null,
    savingsUsd: 801,
    savingsPct: 45,
    periodLabel: 'one-time · perpetual license',
    dailyBreakdownLabel: 'Pay once · Saves $1,800+ over 10 yrs vs monthly',
    savingsHeadline: 'Zero recurring fees forever',
    isLifetime: true,
    tagline: 'Perpetual enterprise workspace ownership with multi-seat governance and unlimited AI & studio usage.',
    features: [
      'Perpetual Enterprise license — never pay another renewal bill',
      'Multi-seat team workspace governance & organization billing ledger',
      'Dedicated priority capacity across AI Agent, Image Studio & Video Rooms',
      'Permanent 100% ad-free enterprise access + white-glove invoice templates',
    ],
  },
};

export const PLAN_CATALOG: Record<PlanTier, {
  id: PlanTier;
  name: string;
  monthlyUsd: number;
  quarterlyUsd: number;
  annualTotalUsd: number;
  lifetimeUsd?: number;
  tagline: string;
  quotaLabel: string;
  features: string[];
}> = {
  free: {
    id: 'free',
    name: 'Starter',
    monthlyUsd: 0,
    quarterlyUsd: 0,
    annualTotalUsd: 0,
    tagline: 'Dashboard, daily expense tracking & stock portfolio open forever, plus 5 AI & Studio tries.',
    quotaLabel: '5 AI & Studio tries total',
    features: [
      'Always-open Dashboard, daily spends & stock portfolio tracking',
      '5 free tries across Liddy AI, Vision Studio, Slides & Receipt OCR',
      'Live market overview & personal category breakdown',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Plus',
    monthlyUsd: USD_PLANS.monthly.priceUsd,
    quarterlyUsd: USD_PLANS.quarterly.priceUsd,
    annualTotalUsd: USD_PLANS.annual.priceUsd,
    tagline: 'Unlimited AI CFO, Vision Studio, Slides & Clean Swiss Paper Invoicing.',
    quotaLabel: 'Unlimited Plus / Growth / Apex access',
    features: [
      'Unlimited Liddy AI Financial Agent, OCR & autonomous ledger tools',
      'Unlimited Clean Swiss Paper Invoices & Bill-to-Digital templates',
      'Unlimited Mind Maps, Gamma-style HTML Decks & HD Video Calls',
      '100% ad-free workspace with instant downloadable & email receipts',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    monthlyUsd: 0,
    quarterlyUsd: 0,
    annualTotalUsd: 0,
    lifetimeUsd: USD_PLANS.lifetime.priceUsd,
    tagline: 'Perpetual lifetime workspace license for teams, studios, and enterprises.',
    quotaLabel: 'Lifetime perpetual license',
    features: [
      'Perpetual lifetime unlock with zero recurring subscription fees',
      'Multi-seat organization support, analytics & custom MCP workflows',
      'Unlimited AI Studio, Voice CFO, Invoicing & HD Video Collaboration',
      '100% ad-free forever across all connected seats and devices',
    ],
  },
};

export function getPlanDisplayName(planTier: PlanTier, billingCycle?: BillingCycle | string): string {
  if (planTier === 'enterprise' || billingCycle === 'lifetime') return USD_PLANS.lifetime.title;
  if (planTier === 'free') return PLAN_CATALOG.free.name;
  if (billingCycle === 'annual') return USD_PLANS.annual.title;
  if (billingCycle === 'quarterly') return USD_PLANS.quarterly.title;
  if (billingCycle === 'monthly') return USD_PLANS.monthly.title;
  return 'Plus';
}

export interface CountryCurrencySpec {
  currencyCode: string;
  currencySymbol: string;
  countryName: string;
}

export const COUNTRY_CURRENCY_MAP: Record<string, CountryCurrencySpec> = {
  US: { currencyCode: 'USD', currencySymbol: '$', countryName: 'United States' },
  IN: { currencyCode: 'INR', currencySymbol: '₹', countryName: 'India' },
  GB: { currencyCode: 'GBP', currencySymbol: '£', countryName: 'United Kingdom' },
  EU: { currencyCode: 'EUR', currencySymbol: '€', countryName: 'European Union' },
  DE: { currencyCode: 'EUR', currencySymbol: '€', countryName: 'Germany' },
  FR: { currencyCode: 'EUR', currencySymbol: '€', countryName: 'France' },
  IT: { currencyCode: 'EUR', currencySymbol: '€', countryName: 'Italy' },
  ES: { currencyCode: 'EUR', currencySymbol: '€', countryName: 'Spain' },
  NL: { currencyCode: 'EUR', currencySymbol: '€', countryName: 'Netherlands' },
  IE: { currencyCode: 'EUR', currencySymbol: '€', countryName: 'Ireland' },
  JP: { currencyCode: 'JPY', currencySymbol: '¥', countryName: 'Japan' },
  CA: { currencyCode: 'CAD', currencySymbol: 'C$', countryName: 'Canada' },
  AU: { currencyCode: 'AUD', currencySymbol: 'A$', countryName: 'Australia' },
  SG: { currencyCode: 'SGD', currencySymbol: 'S$', countryName: 'Singapore' },
  AE: { currencyCode: 'AED', currencySymbol: 'د.إ', countryName: 'United Arab Emirates' },
  CH: { currencyCode: 'CHF', currencySymbol: 'CHF', countryName: 'Switzerland' },
  BR: { currencyCode: 'BRL', currencySymbol: 'R$', countryName: 'Brazil' },
  MX: { currencyCode: 'MXN', currencySymbol: 'MX$', countryName: 'Mexico' },
  KR: { currencyCode: 'KRW', currencySymbol: '₩', countryName: 'South Korea' },
  SA: { currencyCode: 'SAR', currencySymbol: '﷼', countryName: 'Saudi Arabia' },
  SE: { currencyCode: 'SEK', currencySymbol: 'kr', countryName: 'Sweden' },
  NZ: { currencyCode: 'NZD', currencySymbol: 'NZ$', countryName: 'New Zealand' },
  ZA: { currencyCode: 'ZAR', currencySymbol: 'R', countryName: 'South Africa' },
  PH: { currencyCode: 'PHP', currencySymbol: '₱', countryName: 'Philippines' },
  ID: { currencyCode: 'IDR', currencySymbol: 'Rp', countryName: 'Indonesia' },
  MY: { currencyCode: 'MYR', currencySymbol: 'RM', countryName: 'Malaysia' },
};

export const GLOBAL_CURRENCY_OPTIONS: Array<{
  code: string;
  symbol: string;
  label: string;
}> = [
  { code: 'USD', symbol: '$', label: 'USD ($) — US Dollar' },
  { code: 'INR', symbol: '₹', label: 'INR (₹) — Indian Rupee' },
  { code: 'EUR', symbol: '€', label: 'EUR (€) — Euro' },
  { code: 'GBP', symbol: '£', label: 'GBP (£) — British Pound' },
  { code: 'JPY', symbol: '¥', label: 'JPY (¥) — Japanese Yen' },
  { code: 'AUD', symbol: 'A$', label: 'AUD (A$) — Australian Dollar' },
  { code: 'CAD', symbol: 'C$', label: 'CAD (C$) — Canadian Dollar' },
  { code: 'SGD', symbol: 'S$', label: 'SGD (S$) — Singapore Dollar' },
  { code: 'AED', symbol: 'د.إ', label: 'AED (د.إ) — UAE Dirham' },
  { code: 'CHF', symbol: 'CHF', label: 'CHF — Swiss Franc' },
  { code: 'BRL', symbol: 'R$', label: 'BRL (R$) — Brazilian Real' },
  { code: 'MXN', symbol: 'MX$', label: 'MXN (MX$) — Mexican Peso' },
  { code: 'KRW', symbol: '₩', label: 'KRW (₩) — South Korean Won' },
  { code: 'SEK', symbol: 'kr', label: 'SEK (kr) — Swedish Krona' },
  { code: 'NZD', symbol: 'NZ$', label: 'NZD (NZ$) — New Zealand Dollar' },
  { code: 'ZAR', symbol: 'R', label: 'ZAR (R) — South African Rand' },
  { code: 'PHP', symbol: '₱', label: 'PHP (₱) — Philippine Peso' },
  { code: 'IDR', symbol: 'Rp', label: 'IDR (Rp) — Indonesian Rupiah' },
  { code: 'MYR', symbol: 'RM', label: 'MYR (RM) — Malaysian Ringgit' },
];

export function resolveCurrencyForCountry(countryCode: string): CountryCurrencySpec {
  const code = String(countryCode || 'US').trim().toUpperCase();
  return COUNTRY_CURRENCY_MAP[code] || COUNTRY_CURRENCY_MAP.US;
}

export function formatLocalFxEstimate(usdAmount: number, geo?: GeoCurrencyState | null): string | null {
  if (!geo || geo.currencyCode === 'USD' || !Number.isFinite(geo.usdToLocalRate) || geo.usdToLocalRate <= 0) {
    return null;
  }
  const converted = usdAmount * geo.usdToLocalRate;
  const zeroDecimal = geo.currencyCode === 'JPY' || geo.currencyCode === 'KRW' || geo.currencyCode === 'IDR';
  const decimals = zeroDecimal ? 0 : converted >= 100 ? 0 : 2;
  const formatted = converted.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `≈ ${geo.currencySymbol}${formatted} ${geo.currencyCode}`;
}

export interface RegionalPaymentOption {
  rail: PaymentRail;
  label: string;
  subtitle: string;
  connector: string;
}

export const REGIONAL_PAYMENT_OPTIONS: Record<PaymentRegion, RegionalPaymentOption[]> = {
  IN: [
    {
      rail: 'PAYPAL',
      label: 'PayPal (USD Checkout)',
      subtitle: 'PayPal balance or international card settled in USD',
      connector: 'paypal_checkout',
    },
  ],
  INTL: [
    {
      rail: 'PAYPAL',
      label: 'PayPal (USD Checkout)',
      subtitle: 'PayPal balance or card settled in USD',
      connector: 'paypal_checkout',
    },
  ],
};

export function computeLineItemAmounts(item: Pick<InvoiceLineItem, 'quantity' | 'unitPrice' | 'discountPercent' | 'taxPercent'>) {
  const qty = Math.max(0, Number(item.quantity) || 0);
  const price = Math.max(0, Number(item.unitPrice) || 0);
  const discPct = Math.max(0, Math.min(100, Number(item.discountPercent) || 0));
  const taxPct = Math.max(0, Math.min(100, Number(item.taxPercent) || 0));

  const gross = qty * price;
  const discount = gross * (discPct / 100);
  const taxable = gross - discount;
  const tax = taxable * (taxPct / 100);
  const total = Math.round((taxable + tax) * 100) / 100;

  return {
    gross: Math.round(gross * 100) / 100,
    discount: Math.round(discount * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    total,
  };
}

export function computeInvoiceTotals(items: Array<Pick<InvoiceLineItem, 'quantity' | 'unitPrice' | 'discountPercent' | 'taxPercent'>>) {
  let subtotal = 0;
  let discountTotal = 0;
  let taxTotal = 0;
  let grandTotal = 0;

  for (const item of items) {
    const res = computeLineItemAmounts(item);
    subtotal += res.gross;
    discountTotal += res.discount;
    taxTotal += res.tax;
    grandTotal += res.total;
  }

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    discountTotal: Math.round(discountTotal * 100) / 100,
    taxTotal: Math.round(taxTotal * 100) / 100,
    grandTotal: Math.round(grandTotal * 100) / 100,
  };
}

export function shouldShowAdsForPlan(planTier: PlanTier, adFreeOverride?: boolean): boolean {
  if (adFreeOverride === true) return false;
  return planTier === 'free';
}

export function shouldWatermarkExport(
  planTier: PlanTier,
  isAdminUser: boolean,
  freeTriesRemaining: number,
  isPostLimitPreview = false
): boolean {
  if (isAdminUser || planTier !== 'free') return false;
  if (isPostLimitPreview) return true;
  return freeTriesRemaining < 0;
}

export function getPlanCheckoutCharge(
  planTier: PlanTier,
  billingCycle: BillingCycle,
  _region?: PaymentRegion
): {
  currency: 'USD';
  symbol: '$';
  totalCharge: number;
  usdEquivalent: number;
  cycleLabel: string;
} {
  if (planTier === 'free') {
    return {
      currency: 'USD',
      symbol: '$',
      totalCharge: 0,
      usdEquivalent: 0,
      cycleLabel: 'Free',
    };
  }

  if (planTier === 'enterprise' || billingCycle === 'lifetime') {
    return {
      currency: 'USD',
      symbol: '$',
      totalCharge: USD_PLANS.lifetime.priceUsd,
      usdEquivalent: USD_PLANS.lifetime.priceUsd,
      cycleLabel: 'Enterprise Perpetual License',
    };
  }

  if (billingCycle === 'annual') {
    return {
      currency: 'USD',
      symbol: '$',
      totalCharge: USD_PLANS.annual.priceUsd,
      usdEquivalent: USD_PLANS.annual.priceUsd,
      cycleLabel: '1 Year Apex Plan',
    };
  }

  if (billingCycle === 'quarterly') {
    return {
      currency: 'USD',
      symbol: '$',
      totalCharge: USD_PLANS.quarterly.priceUsd,
      usdEquivalent: USD_PLANS.quarterly.priceUsd,
      cycleLabel: '3 Months Growth Plan',
    };
  }

  return {
    currency: 'USD',
    symbol: '$',
    totalCharge: USD_PLANS.monthly.priceUsd,
    usdEquivalent: USD_PLANS.monthly.priceUsd,
    cycleLabel: '1 Month Plus Plan',
  };
}
