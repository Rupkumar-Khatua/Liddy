import React, { useState } from 'react';
import { useFinMind } from '../context/FinMindContext';
import { PlanTier, WindowId, BillingCycle, HyperswitchPaymentRecord } from '../types';
import {
  PLAN_CATALOG,
  FREE_FEATURE_TRY_LIMIT,
  USD_PLANS,
  UsdPlanSpec,
} from '../utils/financeMath';
import { HyperswitchCheckoutModal } from './HyperswitchCheckoutModal';

interface PricingWindowProps {
  onNavigateWindow?: (windowId: WindowId) => void;
  isModal?: boolean;
  modalReason?: string;
  onCloseModal?: () => void;
}

const ORDERED_PAID_PLANS: UsdPlanSpec[] = [
  USD_PLANS.monthly,
  USD_PLANS.quarterly,
  USD_PLANS.annual,
  USD_PLANS.lifetime,
];

export const PricingWindow: React.FC<PricingWindowProps> = ({
  onNavigateWindow,
  isModal = false,
  modalReason,
  onCloseModal,
}) => {
  const {
    planTier,
    planExpiresAt,
    freeTriesRemaining,
    reducedMotion,
    currentUser,
    openAuthModal,
  } = useFinMind();

  const [checkoutSpec, setCheckoutSpec] = useState<{
    planTier: 'pro' | 'enterprise';
    billingCycle: BillingCycle;
  } | null>(null);
  const [upgradeNotice, setUpgradeNotice] = useState<string | null>(null);

  const handleSelectPaidCard = (spec: UsdPlanSpec) => {
    setUpgradeNotice(null);
    setCheckoutSpec({
      planTier: spec.planTier,
      billingCycle: spec.billingCycle,
    });
  };

  const handleCheckoutSuccess = (payment: HyperswitchPaymentRecord) => {
    const planName = PLAN_CATALOG[payment.planTier as PlanTier]?.name || 'Plus';
    setUpgradeNotice(`${planName} activated via verified PayPal (USD) checkout.`);
    if (isModal && onCloseModal) {
      window.setTimeout(() => onCloseModal(), 1200);
    }
  };

  return (
    <div className="space-y-6 animate-enter">
      {/* Compact Header + Single-Line Value Highlights */}
      <div className="flex flex-col gap-2 border-b border-neutral-200/80 dark:border-neutral-800 pb-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400 font-semibold">
            {isModal ? 'Unlock Full Studio' : 'Plans & Access · USD'}
          </p>
          <div className="flex items-center gap-2">
            {(!currentUser || currentUser.isGuest) && (
              <button
                type="button"
                onClick={() => openAuthModal('Sign In to Sync Account')}
                className="px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px] font-bold text-neutral-800 dark:text-neutral-200 cursor-pointer whitespace-nowrap"
              >
                Sign In to Sync
              </button>
            )}
            {isModal && onCloseModal && (
              <button
                type="button"
                onClick={onCloseModal}
                aria-label="Close upgrade window"
                className="md:hidden w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 flex items-center justify-center text-sm font-bold cursor-pointer"
              >
                &times;
              </button>
            )}
          </div>
        </div>

        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-neutral-900 dark:text-white">
          Simple USD plans built for scale.
        </h1>

        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {modalReason ||
            `Starter keeps Dashboard, Expenses & Portfolio open forever (${freeTriesRemaining}/${FREE_FEATURE_TRY_LIMIT} AI & Studio tries left) — upgrade anytime via USD PayPal for unlimited ad-free access.`}
        </p>
      </div>

      {(planTier === 'pro' || planTier === 'enterprise') && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200 font-medium">
          <span>
            {planTier === 'enterprise'
              ? 'Enterprise License active — perpetual unlimited ad-free access enabled.'
              : planExpiresAt
              ? `Paid access active through ${new Date(planExpiresAt).toLocaleDateString()}.`
              : 'Paid access active — unlimited ad-free access enabled.'}
          </span>
        </div>
      )}

      {upgradeNotice && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-sm font-semibold flex items-center justify-between gap-4">
          <span>&#10003; {upgradeNotice}</span>
          {onNavigateWindow && (
            <button
              type="button"
              onClick={() => onNavigateWindow('overview')}
              className="px-4 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Open Workspace &rarr;
            </button>
          )}
        </div>
      )}

      {/* 4 Clean USD Plans: Plus ($15) -> Growth ($39) -> Apex ($119 Flagship) -> Enterprise ($999) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
        {ORDERED_PAID_PLANS.map((card) => {
          const isFlagship = Boolean(card.isFlagship);
          const isEnterprise = Boolean(card.isLifetime);
          const isCurrent =
            (isEnterprise && planTier === 'enterprise') ||
            (!isEnterprise && planTier === 'pro' && isFlagship);

          const cardInner = (
            <div
              className={`h-full rounded-[1.15rem] p-6 flex flex-col justify-between transition-all ${
                isFlagship
                  ? 'bg-[#0A0B0E] text-white'
                  : isEnterprise
                  ? 'bg-[#11131B] text-white'
                  : card.billingCycle === 'quarterly'
                  ? 'bg-[#F4F5F7] dark:bg-[#171920] border border-neutral-300 dark:border-neutral-700/80 text-neutral-900 dark:text-white shadow-sm'
                  : 'bg-white dark:bg-neutral-900 border border-[#E5E5E5] dark:border-neutral-800 text-neutral-900 dark:text-neutral-100'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 min-h-[24px]">
                  <div>
                    <h2 className="text-lg font-extrabold tracking-tight">{card.title}</h2>
                    <p
                      className={`text-[11px] font-mono mt-0.5 ${
                        isFlagship
                          ? 'text-sky-400 font-bold'
                          : isEnterprise
                          ? 'text-amber-300 font-bold'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {card.audience}
                    </p>
                  </div>
                  {isCurrent && (
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400 shrink-0">
                      Active
                    </span>
                  )}
                </div>

                {/* Price + Anchoring + Savings Math (USD Only) */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-4xl font-extrabold font-mono tabular-nums tracking-tight">
                      ${card.priceUsd}
                    </span>
                    {card.compareAtUsd && (
                      <span
                        className={`text-sm font-mono tabular-nums line-through ${
                          isFlagship || isEnterprise
                            ? 'text-neutral-500'
                            : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      >
                        ${card.compareAtUsd.toLocaleString()}
                      </span>
                    )}
                    <span
                      className={`text-xs ${
                        isFlagship || isEnterprise
                          ? 'text-neutral-400'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {card.periodLabel}
                    </span>
                  </div>

                  <p
                    className={`text-xs font-mono tabular-nums font-bold ${
                      isFlagship
                        ? 'text-emerald-400'
                        : isEnterprise
                        ? 'text-amber-300'
                        : card.savingsUsd > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {card.dailyBreakdownLabel}
                  </p>

                  {card.savingsHeadline && (
                    <p
                      className={`text-xs font-semibold ${
                        isFlagship
                          ? 'text-sky-300'
                          : isEnterprise
                          ? 'text-amber-200'
                          : 'text-indigo-700 dark:text-sky-300'
                      }`}
                    >
                      &#9733; {card.savingsHeadline}
                    </p>
                  )}
                </div>

                <p
                  className={`text-xs leading-relaxed ${
                    isFlagship || isEnterprise
                      ? 'text-neutral-300'
                      : 'text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  {card.tagline}
                </p>

                <ul
                  className={`space-y-2.5 pt-4 border-t ${
                    isFlagship || isEnterprise
                      ? 'border-white/10'
                      : 'border-neutral-200/80 dark:border-neutral-800'
                  }`}
                >
                  {card.features.map((pt) => (
                    <li key={pt} className="flex items-start gap-2.5 text-xs leading-relaxed">
                      <span
                        className={`font-bold shrink-0 ${
                          isFlagship
                            ? 'text-emerald-400'
                            : isEnterprise
                            ? 'text-amber-400'
                            : 'text-neutral-900 dark:text-white'
                        }`}
                      >
                        &#10003;
                      </span>
                      <span
                        className={
                          isFlagship || isEnterprise
                            ? 'text-neutral-200'
                            : 'text-neutral-700 dark:text-neutral-300'
                        }
                      >
                        {pt}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-6 space-y-2">
                {isEnterprise ? (
                  <div className="p-[2px] rounded-2xl bg-gradient-to-r from-[#FEF08A] via-[#F59E0B] to-[#FDE047] shadow-[0_0_24px_rgba(245,158,11,0.62)] ring-2 ring-amber-400/90">
                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() => handleSelectPaidCard(card)}
                      className="w-full py-3 px-4 rounded-[14px] text-xs font-extrabold tracking-tight bg-[#0B0D14] hover:bg-[#141826] text-amber-200 border border-amber-300/60 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-inner"
                    >
                      {isCurrent ? 'Active Plan' : `Unlock ${card.title} ($${card.priceUsd}) →`}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => handleSelectPaidCard(card)}
                    className={`w-full py-3 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                      isFlagship
                        ? 'bg-white text-neutral-950 hover:bg-neutral-100 shadow-sm'
                        : card.billingCycle === 'quarterly'
                        ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:opacity-90'
                        : 'border border-neutral-900 dark:border-white/30 text-neutral-900 dark:text-white hover:bg-neutral-900 hover:text-white dark:hover:bg-white dark:hover:text-neutral-950'
                    }`}
                  >
                    {isCurrent ? 'Active Plan' : `Unlock ${card.title} ($${card.priceUsd}) →`}
                  </button>
                )}
                <p
                  className={`text-[10px] font-mono text-center ${
                    isFlagship || isEnterprise ? 'text-neutral-400' : 'text-neutral-500'
                  }`}
                >
                  USD PayPal Checkout · Instant Activation
                </p>
              </div>
            </div>
          );

          if (isFlagship) {
            return (
              <div
                key={card.id}
                className={reducedMotion ? 'gemini-yearly-card-reduced' : 'gemini-yearly-card'}
              >
                {cardInner}
              </div>
            );
          }

          if (isEnterprise) {
            return (
              <div
                key={card.id}
                className="p-[2px] rounded-[1.25rem] bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-600 shadow-[0_14px_34px_-10px_rgba(217,119,6,0.45)] flex flex-col"
              >
                {cardInner}
              </div>
            );
          }

          return (
            <div key={card.id} className="flex flex-col">
              {cardInner}
            </div>
          );
        })}
      </div>

      {checkoutSpec && (
        <HyperswitchCheckoutModal
          isOpen={Boolean(checkoutSpec)}
          planTier={checkoutSpec.planTier}
          billingCycle={checkoutSpec.billingCycle}
          onClose={() => setCheckoutSpec(null)}
          onSuccess={handleCheckoutSuccess}
        />
      )}
    </div>
  );
};

export default PricingWindow;
