import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { loadScript } from '@paypal/paypal-js';
import { useFinMind } from '../context/FinMindContext';
import {
  BillingCycle,
  HyperswitchPaymentRecord,
  PaymentDeliveryStatus,
  ChannelDeliveryStatus,
} from '../types';
import {
  USD_PLANS,
  getPlanCheckoutCharge,
  getPlanDisplayName,
} from '../utils/financeMath';
import {
  connectGmailForReceipts,
  getGmailAccessToken,
  getGmailTokenEmail,
  hasGmailAccessToken,
} from '../firebase';
import {
  dispatchInvoiceViaGmailApi,
  GeneratedEmailReceipt,
  triggerFileDownload,
} from '../services/emailReceiptService';
import { acquireBodyScrollLock } from '../utils/scrollLock';

interface HyperswitchCheckoutModalProps {
  isOpen: boolean;
  planTier: 'pro' | 'enterprise';
  billingCycle: BillingCycle;
  onClose: () => void;
  onSuccess?: (payment: HyperswitchPaymentRecord) => void;
}

const CHECKOUT_PLAN_OPTIONS: Array<{
  id: BillingCycle;
  name: string;
  cadence: string;
  price: number;
  highlight?: string;
}> = [
  {
    id: 'monthly',
    name: USD_PLANS.monthly.title,
    cadence: 'Monthly',
    price: USD_PLANS.monthly.priceUsd,
  },
  {
    id: 'quarterly',
    name: USD_PLANS.quarterly.title,
    cadence: '3 Months',
    price: USD_PLANS.quarterly.priceUsd,
    highlight: 'Save 13%',
  },
  {
    id: 'annual',
    name: USD_PLANS.annual.title,
    cadence: 'Yearly',
    price: USD_PLANS.annual.priceUsd,
    highlight: 'Popular · Save 34%',
  },
  {
    id: 'lifetime',
    name: USD_PLANS.lifetime.title,
    cadence: 'Lifetime',
    price: USD_PLANS.lifetime.priceUsd,
    highlight: 'Perpetual',
  },
];

export const HyperswitchCheckoutModal: React.FC<HyperswitchCheckoutModalProps> = ({
  isOpen,
  planTier,
  billingCycle,
  onClose,
  onSuccess,
}) => {
  const {
    currentUser,
    recordGatewayPayment,
    refreshEntitlement,
    getAdminAuthHeaders,
    payoutConfig,
  } = useFinMind();

  const [cycle, setCycle] = useState<BillingCycle>(
    planTier === 'enterprise' ? 'lifetime' : billingCycle
  );
  const effectiveTier: 'pro' | 'enterprise' = cycle === 'lifetime' ? 'enterprise' : 'pro';

  const [billingEmail, setBillingEmail] = useState(currentUser?.email || '');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [paypalSdkLoading, setPaypalSdkLoading] = useState(false);
  const paypalButtonsContainerRef = useRef<HTMLDivElement | null>(null);
  const activePaymentIdRef = useRef<string>('');

  const [confirmedPayment, setConfirmedPayment] = useState<HyperswitchPaymentRecord | null>(null);
  const [receiptEmail, setReceiptEmail] = useState<GeneratedEmailReceipt | null>(null);
  const [deliveryStatus, setDeliveryStatus] = useState<PaymentDeliveryStatus | null>(null);

  const [gmailConnected, setGmailConnected] = useState<boolean>(hasGmailAccessToken());
  const [gmailSenderEmail, setGmailSenderEmail] = useState<string>(getGmailTokenEmail() || '');
  const [sendingGmail, setSendingGmail] = useState(false);
  const [gmailSendStatus, setGmailSendStatus] = useState<string | null>(null);
  const [gmailError, setGmailError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCycle(planTier === 'enterprise' ? 'lifetime' : billingCycle);
    setErrorMsg(null);
    setProcessing(false);
    setConfirmedPayment(null);
    setReceiptEmail(null);
    setDeliveryStatus(null);
    setGmailSendStatus(null);
    setGmailError(null);
    setGmailConnected(hasGmailAccessToken());
    setGmailSenderEmail(getGmailTokenEmail() || '');
    activePaymentIdRef.current = '';
  }, [isOpen, planTier, billingCycle]);

  useEffect(() => {
    if (currentUser?.email && !billingEmail) {
      setBillingEmail(currentUser.email);
    }
  }, [currentUser, billingEmail]);

  useEffect(() => {
    if (!isOpen) return;
    return acquireBodyScrollLock();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !processing) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, processing, onClose]);

  const validateBuyerDetails = useCallback((): { ok: true; email: string } | { ok: false; error: string } => {
    const email = billingEmail.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'Enter a valid billing email address for your payment receipt.' };
    }
    return { ok: true, email };
  }, [billingEmail]);

  const checkoutStateRef = useRef({
    effectiveTier,
    cycle,
    userId: currentUser?.uid || 'guest',
    userName: currentUser?.displayName || 'Liddy Member',
    validateBuyerDetails,
    recordGatewayPayment,
    refreshEntitlement,
    getAdminAuthHeaders,
    onSuccess,
  });

  useEffect(() => {
    checkoutStateRef.current = {
      effectiveTier,
      cycle,
      userId: currentUser?.uid || 'guest',
      userName: currentUser?.displayName || 'Liddy Member',
      validateBuyerDetails,
      recordGatewayPayment,
      refreshEntitlement,
      getAdminAuthHeaders,
      onSuccess,
    };
  }, [
    effectiveTier,
    cycle,
    currentUser?.uid,
    currentUser?.displayName,
    validateBuyerDetails,
    recordGatewayPayment,
    refreshEntitlement,
    getAdminAuthHeaders,
    onSuccess,
  ]);

  const paypalReady = Boolean(
    isOpen &&
      !confirmedPayment &&
      payoutConfig.paypalEnabled &&
      payoutConfig.paypalClientId
  );

  useEffect(() => {
    if (!paypalReady || !payoutConfig.paypalClientId) {
      return;
    }
    const container = paypalButtonsContainerRef.current;
    if (!container) return;

    let cancelled = false;
    let buttonsInstance: { render: (el: HTMLElement) => Promise<void>; isEligible?: () => boolean; close?: () => Promise<void> } | null = null;
    setPaypalSdkLoading(true);
    setErrorMsg(null);
    container.replaceChildren();

    loadScript({
      clientId: payoutConfig.paypalClientId,
      currency: 'USD',
      intent: 'capture',
      components: 'buttons',
      disableFunding: 'paylater',
    })
      .then((paypal) => {
        if (cancelled || !paypal?.Buttons || !paypalButtonsContainerRef.current) return;
        paypalButtonsContainerRef.current.replaceChildren();
        const instance = paypal.Buttons({
          style: {
            layout: 'vertical',
            color: 'gold',
            shape: 'rect',
            label: 'paypal',
            height: 46,
          },
          onClick: () => {
            if (!cancelled) setErrorMsg(null);
          },
          createOrder: async () => {
            if (!cancelled) setErrorMsg(null);
            const snap = checkoutStateRef.current;
            const check = snap.validateBuyerDetails();
            if (!check.ok) {
              if (!cancelled) setErrorMsg(check.error);
              throw new Error(check.error);
            }
            const authHeaders = await snap.getAdminAuthHeaders().catch(() => ({}));
            const resp = await fetch('/api/payments/paypal/create-order', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...authHeaders },
              body: JSON.stringify({
                planTier: snap.effectiveTier,
                billingCycle: snap.cycle,
                userId: snap.userId,
                userEmail: check.email,
                userName: snap.userName,
              }),
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || !data.orderId) {
              const msg = data.error || 'Unable to start PayPal order.';
              if (!cancelled) setErrorMsg(msg);
              throw new Error(msg);
            }
            activePaymentIdRef.current = String(data.paymentId || '');
            return data.orderId;
          },
          onApprove: async (data, actions) => {
            if (!cancelled) {
              setProcessing(true);
              setErrorMsg(null);
            }
            const snap = checkoutStateRef.current;
            const check = snap.validateBuyerDetails();
            try {
              const authHeaders = await snap.getAdminAuthHeaders().catch(() => ({}));
              const resp = await fetch('/api/payments/paypal/capture-order', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...authHeaders },
                body: JSON.stringify({
                  paymentId: activePaymentIdRef.current || undefined,
                  orderId: data.orderID,
                  userId: snap.userId,
                  userEmail: check.ok ? check.email : undefined,
                  userName: snap.userName,
                }),
              });
              const result = await resp.json().catch(() => ({}));
              if (!resp.ok) {
                if (result.issue === 'INSTRUMENT_DECLINED' && actions?.restart) {
                  if (!cancelled) setProcessing(false);
                  return actions.restart();
                }
                throw new Error(result.error || 'PayPal capture verification failed.');
              }
              const confirmed: HyperswitchPaymentRecord = result.payment;
              await snap.recordGatewayPayment(confirmed);
              await snap.refreshEntitlement();
              if (!cancelled) {
                setConfirmedPayment(confirmed);
                if (result.receiptEmail) setReceiptEmail(result.receiptEmail);
                if (result.deliveryStatus) setDeliveryStatus(result.deliveryStatus);
              }
              snap.onSuccess?.(confirmed);
            } catch (err: any) {
              if (!cancelled) {
                setErrorMsg(err?.message || 'Unable to verify PayPal payment capture.');
              }
            } finally {
              if (!cancelled) setProcessing(false);
            }
          },
          onCancel: () => {
            if (!cancelled) {
              setProcessing(false);
              setErrorMsg(null);
            }
          },
          onError: (err: any) => {
            const msg = String(err?.message || err || '').trim();
            if (!cancelled) setProcessing(false);
            if (/window closed|popup close|zoid destroyed/i.test(msg)) {
              if (!cancelled) setErrorMsg(null);
              return;
            }
            if (!cancelled) {
              setErrorMsg(msg || 'PayPal checkout encountered an error.');
            }
          },
        });
        buttonsInstance = instance;
        if (typeof instance.isEligible === 'function' && !instance.isEligible()) {
          if (!cancelled) {
            setErrorMsg('PayPal Smart Checkout is unavailable in this browser session.');
          }
          return;
        }
        return instance.render(paypalButtonsContainerRef.current);
      })
      .catch((err: any) => {
        if (!cancelled) {
          const msg = String(err?.message || '').trim();
          if (/zoid destroyed|target element does not exist/i.test(msg)) return;
          setErrorMsg(msg || 'Unable to load PayPal Smart Buttons. Verify Client ID in Admin → Payments.');
        }
      })
      .finally(() => {
        if (!cancelled) setPaypalSdkLoading(false);
      });

    return () => {
      cancelled = true;
      if (buttonsInstance?.close) {
        void buttonsInstance.close().catch(() => {});
      }
    };
  }, [paypalReady, payoutConfig.paypalClientId]);

  if (!isOpen) return null;

  const activeSpec = USD_PLANS[cycle] || USD_PLANS.monthly;
  const charge = getPlanCheckoutCharge(effectiveTier, cycle);
  const planTitle = activeSpec.title;
  const confirmedPlanTitle = confirmedPayment
    ? getPlanDisplayName(confirmedPayment.planTier, confirmedPayment.billingCycle)
    : planTitle;
  const paypalConfigured = Boolean(payoutConfig.paypalEnabled && payoutConfig.paypalClientId);

  const handleSendViaGmail = async () => {
    if (!receiptEmail || !confirmedPayment) return;
    setGmailError(null);
    setGmailSendStatus(null);
    setSendingGmail(true);
    try {
      let token = getGmailAccessToken();
      if (!token) {
        const res = await connectGmailForReceipts();
        token = res.accessToken;
        setGmailConnected(true);
        setGmailSenderEmail(res.email || '');
      }
      const dispatch = await dispatchInvoiceViaGmailApi({
        accessToken: token,
        senderEmail: gmailSenderEmail,
        recipientEmail: confirmedPayment.userEmail || billingEmail.trim(),
        subject: receiptEmail.subject,
        htmlBody: receiptEmail.htmlBody,
      });
      setGmailSendStatus(
        `Delivered from ${gmailSenderEmail || 'your Gmail'} to ${confirmedPayment.userEmail || billingEmail.trim()} (Gmail ID: ${dispatch.id})`
      );
    } catch (err: any) {
      setGmailError(err?.message || 'Gmail receipt send failed.');
    } finally {
      setSendingGmail(false);
    }
  };

  const renderChannelBadge = (label: string, ch?: ChannelDeliveryStatus) => {
    const status = ch?.status || 'not_configured';
    const statusColor =
      status === 'sent'
        ? 'text-emerald-600 dark:text-emerald-400'
        : status === 'failed'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';
    const statusText =
      status === 'sent'
        ? `Sent${ch?.provider ? ` · ${ch.provider}` : ''}`
        : status === 'failed'
        ? 'Failed'
        : 'Saved for download';

    return (
      <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#171921] border border-neutral-200/80 dark:border-white/10 space-y-1 text-left">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-neutral-900 dark:text-white">{label}</span>
          <span className={`text-[11px] font-mono font-semibold ${statusColor}`}>
            {statusText}
          </span>
        </div>
        {ch?.detail && (
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 break-words leading-snug">
            {ch.detail}
          </p>
        )}
      </div>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] bg-[#F7F8FA] dark:bg-[#09090B] text-neutral-900 dark:text-neutral-100 overflow-y-auto animate-enter"
      role="dialog"
      aria-modal="true"
      aria-label="Liddy Full-Screen USD Checkout"
    >
      <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN: Stripe-Style Merchant & Pure USD Order Summary */}
        <section className="lg:col-span-5 bg-[#F3F4F6] dark:bg-[#0C0D12] border-b lg:border-b-0 lg:border-r border-neutral-200/90 dark:border-white/10 flex flex-col justify-between">
          <div className="max-w-lg w-full mx-auto px-6 py-8 sm:px-10 lg:py-14 flex-1 flex flex-col justify-between gap-8">
            <div className="space-y-8">
              {/* Top Navigation & Merchant Identity */}
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  disabled={processing}
                  onClick={onClose}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <span aria-hidden="true">&larr;</span>
                  <span>Back to workspace</span>
                </button>
                <div className="flex items-center gap-2 text-xs font-mono text-neutral-500 dark:text-neutral-400">
                  <span className="font-bold text-neutral-900 dark:text-white">Liddy</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>{payoutConfig.paypalEnvironment === 'live' ? 'USD Live' : 'USD Sandbox'}</span>
                </div>
              </div>

              {/* Hero Plan Price Display (Pure USD) */}
              <div className="space-y-2.5">
                <p className="text-xs font-mono uppercase tracking-[0.16em] text-indigo-600 dark:text-sky-400 font-semibold">
                  {confirmedPayment
                    ? `Paid · ${confirmedPlanTitle}`
                    : cycle === 'lifetime'
                    ? `Activate Liddy ${planTitle}`
                    : `Subscribe to Liddy ${planTitle}`}
                </p>
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span className="text-4xl sm:text-5xl font-extrabold font-mono tabular-nums tracking-tight text-neutral-950 dark:text-white">
                    ${charge.totalCharge.toFixed(2)}
                  </span>
                  <span className="text-sm font-mono font-semibold text-neutral-500 dark:text-neutral-400">
                    USD {activeSpec.periodLabel}
                  </span>
                </div>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed max-w-md">
                  {activeSpec.tagline}
                </p>
              </div>

              {/* Interactive Tier Selector (disabled once settled) */}
              {!confirmedPayment && (
                <div className="space-y-2.5">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 font-semibold">
                    Select Plan Tier
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {CHECKOUT_PLAN_OPTIONS.map((item) => {
                      const active = cycle === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={processing}
                          onClick={() => setCycle(item.id)}
                          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                            active
                              ? 'border-neutral-950 dark:border-white bg-white dark:bg-[#151720] ring-1 ring-neutral-950 dark:ring-white'
                              : 'border-neutral-200/90 dark:border-white/10 bg-white/60 dark:bg-white/[0.02] hover:border-neutral-400 dark:hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-sm font-bold text-neutral-950 dark:text-white">
                              {item.name}
                            </span>
                            <span className="text-sm font-mono tabular-nums font-extrabold text-neutral-950 dark:text-white">
                              ${item.price}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1.5 mt-1 text-[11px]">
                            <span className="text-neutral-500 dark:text-neutral-400">{item.cadence}</span>
                            {item.highlight && (
                              <span
                                className={`font-mono font-semibold ${
                                  item.id === 'annual'
                                    ? 'text-indigo-600 dark:text-sky-400'
                                    : item.id === 'lifetime'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {item.highlight}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Itemized Pure USD Ledger */}
              <div className="rounded-xl border border-neutral-200/90 dark:border-white/10 bg-white dark:bg-[#13151C] p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-neutral-900 dark:text-white">
                      Liddy {planTitle}
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {charge.cycleLabel}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-neutral-900 dark:text-white">
                    ${charge.totalCharge.toFixed(2)} USD
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4 text-neutral-500 dark:text-neutral-400">
                  <span>Platform fees &amp; tax</span>
                  <span className="font-mono tabular-nums">$0.00 USD</span>
                </div>

                <div className="pt-3 border-t border-neutral-200/80 dark:border-white/10 flex items-center justify-between gap-4">
                  <span className="font-bold text-sm text-neutral-950 dark:text-white">
                    {confirmedPayment ? 'Total paid' : 'Total due today'}
                  </span>
                  <span className="text-lg font-extrabold font-mono tabular-nums text-neutral-950 dark:text-white">
                    ${charge.totalCharge.toFixed(2)} USD
                  </span>
                </div>
              </div>

              {/* Included Capabilities */}
              <ul className="space-y-2 text-xs text-neutral-600 dark:text-neutral-300">
                {activeSpec.features.slice(0, 3).map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5 leading-relaxed">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                      &#10003;
                    </span>
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-neutral-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
              <span>Merchant: {payoutConfig.payeeName || 'Liddy Workspace Billing'}</span>
              <span className="font-mono">Pure USD Settlement</span>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: Focused Stripe-Style Payment & Verified Receipt Canvas */}
        <section className="lg:col-span-7 bg-white dark:bg-[#111217] flex flex-col justify-center">
          <div className="max-w-[460px] w-full mx-auto px-6 py-10 sm:py-14">
            {confirmedPayment ? (
              <div className="space-y-6 animate-enter">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl font-bold shrink-0">
                    &#10003;
                  </div>
                  <div>
                    <p className="text-[11px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-bold">
                      Payment Confirmed
                    </p>
                    <h2 className="text-2xl font-extrabold tracking-tight text-neutral-950 dark:text-white">
                      {confirmedPlanTitle} Activated
                    </h2>
                  </div>
                </div>

                <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Verified settlement of{' '}
                  <strong className="font-mono tabular-nums text-neutral-950 dark:text-white">
                    ${Number(confirmedPayment.amount).toFixed(2)} USD
                  </strong>{' '}
                  completed via PayPal. Your workspace limits and ad-free entitlements are active immediately.
                </p>

                <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171921] border border-neutral-200/80 dark:border-white/10 text-xs font-mono space-y-2.5">
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500">Gateway Ref</span>
                    <span className="font-bold text-neutral-950 dark:text-white break-all text-right">
                      {confirmedPayment.referenceCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500">Billing Email</span>
                    <span className="font-semibold text-neutral-950 dark:text-white truncate">
                      {confirmedPayment.userEmail || billingEmail.trim()}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500">Plan &amp; Currency</span>
                    <span className="font-semibold text-neutral-950 dark:text-white">
                      {confirmedPlanTitle} &middot; USD
                    </span>
                  </div>
                </div>

                {deliveryStatus && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-mono uppercase tracking-wider font-bold text-neutral-500">
                      Receipt Delivery Status
                    </p>
                    {renderChannelBadge('Email Receipt', deliveryStatus.email)}
                  </div>
                )}

                {receiptEmail && (
                  <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#171921] border border-neutral-200/80 dark:border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-neutral-950 dark:text-white">
                          Official Invoice &amp; Receipt
                        </p>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          Download .HTML or .EML or dispatch via Gmail.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            triggerFileDownload(
                              receiptEmail.htmlBody,
                              `${confirmedPayment.referenceCode}-receipt.html`,
                              'text/html'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-white/15 text-[11px] font-semibold cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          .HTML
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            triggerFileDownload(
                              receiptEmail.emlContent,
                              `${confirmedPayment.referenceCode}-receipt.eml`,
                              'message/rfc822'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-white/15 text-[11px] font-semibold cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          .EML
                        </button>
                      </div>
                    </div>

                    {gmailSendStatus && (
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-3 py-2 rounded-lg">
                        &#10003; {gmailSendStatus}
                      </p>
                    )}
                    {gmailError && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-3 py-2 rounded-lg">
                        {gmailError}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={sendingGmail}
                      onClick={handleSendViaGmail}
                      className="w-full py-2.5 px-4 rounded-xl border border-neutral-200 dark:border-white/15 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-900 dark:text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {sendingGmail
                        ? 'Sending Copy via Gmail...'
                        : gmailConnected
                        ? `Forward Receipt via Gmail (${gmailSenderEmail})`
                        : 'Connect Gmail to Forward Receipt'}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-3.5 px-6 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 font-bold text-sm cursor-pointer hover:opacity-90 transition-opacity"
                >
                  Continue into Liddy Workspace &rarr;
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-extrabold tracking-tight text-neutral-950 dark:text-white">
                      Payment details
                    </h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                      Complete your {planTitle} checkout securely in USD via PayPal.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={onClose}
                    aria-label="Close checkout"
                    className="w-9 h-9 rounded-xl border border-neutral-200 dark:border-white/15 hover:bg-neutral-100 dark:hover:bg-white/10 text-neutral-500 dark:text-neutral-400 flex items-center justify-center text-base font-bold cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    &times;
                  </button>
                </div>

                {/* Contact / Receipt Email */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="liddy-checkout-email"
                    className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                  >
                    Billing email
                  </label>
                  <input
                    id="liddy-checkout-email"
                    type="email"
                    required
                    value={billingEmail}
                    onChange={(e) => {
                      setBillingEmail(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="you@company.com"
                    className="w-full px-3.5 py-3 rounded-xl border border-neutral-200 dark:border-white/15 bg-neutral-50 dark:bg-[#171921] text-sm text-neutral-950 dark:text-white outline-none focus:border-neutral-950 dark:focus:border-white transition-colors"
                  />
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Your tax receipt and license confirmation will be issued to this address.
                  </p>
                </div>

                {errorMsg && (
                  <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    {errorMsg}
                  </div>
                )}

                {/* PayPal Smart Checkout Panel */}
                {!currentUser || currentUser.isGuest ? (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    Please sign in with your Google or email account before completing checkout so your {planTitle} license is securely linked to your verified account.
                  </div>
                ) : !paypalConfigured ? (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    PayPal merchant credentials are not configured yet. Ask your administrator to save a PayPal Client ID and Client Secret in{' '}
                    <strong>Admin &rarr; Payments</strong>.
                  </div>
                ) : (
                  <div className="p-5 rounded-xl border border-neutral-200/90 dark:border-white/15 bg-neutral-50/70 dark:bg-[#161821] space-y-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-neutral-950 dark:text-white">
                        PayPal Checkout
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-neutral-500 dark:text-neutral-400">
                        ${charge.totalCharge.toFixed(2)} USD
                      </span>
                    </div>

                    {paypalSdkLoading && (
                      <div className="py-4 text-center text-xs font-mono text-neutral-500 dark:text-neutral-400">
                        Initializing PayPal Smart Checkout...
                      </div>
                    )}

                    {processing && (
                      <div className="py-2 text-center text-xs font-bold text-indigo-600 dark:text-sky-400">
                        Verifying PayPal capture &amp; activating {planTitle}...
                      </div>
                    )}

                    <div ref={paypalButtonsContainerRef} className="min-h-[48px]" />
                  </div>
                )}

                <div className="pt-2 space-y-1 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                  <p>
                    Server-verified via PayPal Orders v2 in USD &middot; Instant workspace unlock
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>,
    document.body
  );
};

export default HyperswitchCheckoutModal;
