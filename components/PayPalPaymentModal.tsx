import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Invoice } from '../types';
import { useFinMind } from '../context/FinMindContext';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import { generatePayPalBrandedQr, resolvePayPalCheckoutUrl } from '../utils/paypalQr';
import { getSafeExternalHref } from '../utils/security';
import { safeSessionStorage } from '../utils/safeStorage';
import {
  useInvoicePaymentStatus,
  InvoicePaymentStatusHook,
} from '../hooks/useInvoicePaymentStatus';

interface PayPalPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: Invoice;
  onPaymentSuccess?: (paymentMethod: string, referenceCode: string, paypalOrderId?: string) => void;
  externalPaymentStatus?: InvoicePaymentStatusHook;
  onApplyQuickAmount?: (amount: number) => void;
  onPayeeChange?: (paypalId: string, payeeName: string) => void;
}

export const PayPalPaymentModal: React.FC<PayPalPaymentModalProps> = ({
  isOpen,
  onClose,
  invoice,
  onPaymentSuccess,
  externalPaymentStatus,
  onApplyQuickAmount,
  onPayeeChange,
}) => {
  const { payoutConfig, updateInvoice } = useFinMind();
  const internalPaymentStatus = useInvoicePaymentStatus(isOpen ? invoice : null, {
    autoFetchOrder: false,
  });
  const paymentStatusHook = externalPaymentStatus || internalPaymentStatus;

  const [paypalId, setPaypalId] = useState(
    invoice.paypalId || payoutConfig.paypalMerchantEmail || ''
  );
  const [payeeName, setPayeeName] = useState(
    invoice.payeeName || invoice.senderName || payoutConfig.payeeName || 'Billing Desk'
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<'pending' | 'verifying' | 'completed'>('pending');
  const [txReference, setTxReference] = useState('');
  const [txError, setTxError] = useState<string | null>(null);
  const [quickAmountInput, setQuickAmountInput] = useState('');
  const [quickAmountError, setQuickAmountError] = useState<string | null>(null);

  const autoCloseTimerRef = useRef<number | null>(null);
  const initializedKeyRef = useRef<string | null>(null);
  const payeeHydratedForInvoiceRef = useRef<string | null>(null);

  const amount = Number(invoice.grandTotal) || 0;
  const rawCurrency = invoice.currency || '$';
  const paypalCurrency = paymentStatusHook.paypalCurrency;
  const paypalConfigured = paymentStatusHook.paypalConfigured;

  const initialPaypalId = (invoice.paypalId || payoutConfig.paypalMerchantEmail || '').trim();
  const paypalIdChanged = paypalId.trim() !== initialPaypalId;

  const checkoutUrl = useMemo(
    () =>
      resolvePayPalCheckoutUrl({
        approveUrl: paypalIdChanged ? null : paymentStatusHook.approveUrl,
        orderId: paypalIdChanged ? null : paymentStatusHook.orderId,
        paypalEnvironment: payoutConfig.paypalEnvironment,
        paypalId,
        amount,
        currencyCode: paypalCurrency,
        invoiceNumber: invoice.invoiceNumber,
      }),
    [
      paypalIdChanged,
      paymentStatusHook.approveUrl,
      paymentStatusHook.orderId,
      payoutConfig.paypalEnvironment,
      paypalId,
      amount,
      paypalCurrency,
      invoice.invoiceNumber,
    ]
  );

  const isCompleted = status === 'completed' || paymentStatusHook.isPaid;

  const completeSettlement = useCallback(
    (method: string, refCode: string, ppOrderId?: string) => {
      setStatus('completed');
      setTxError(null);
      if (invoice.id === 'draft-preview') {
        safeSessionStorage.removeItem('liddy_pending_paypal_draft');
      }
      onPaymentSuccess?.(method, refCode, ppOrderId);
      if (autoCloseTimerRef.current) {
        window.clearTimeout(autoCloseTimerRef.current);
      }
      autoCloseTimerRef.current = window.setTimeout(() => {
        onClose();
      }, 900);
    },
    [invoice.id, onClose, onPaymentSuccess]
  );

  useEffect(() => {
    if (!isOpen) return;
    return acquireBodyScrollLock();
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (autoCloseTimerRef.current) {
        window.clearTimeout(autoCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      payeeHydratedForInvoiceRef.current = null;
      return;
    }

    if (payeeHydratedForInvoiceRef.current !== invoice.id) {
      payeeHydratedForInvoiceRef.current = invoice.id;
      setPaypalId(invoice.paypalId || payoutConfig.paypalMerchantEmail || '');
      setPayeeName(
        invoice.payeeName || invoice.senderName || payoutConfig.payeeName || 'Billing Desk'
      );
    }

    const openKey = `${invoice.id}:${invoice.invoiceNumber}:${amount.toFixed(2)}:${paypalCurrency}`;
    if (initializedKeyRef.current === openKey) return;
    initializedKeyRef.current = openKey;

    setStatus(invoice.paymentStatus === 'paid' ? 'completed' : 'pending');
    setTxReference('');
    setTxError(null);
    setCopied(false);
    setQuickAmountInput('');
    setQuickAmountError(null);

    if (invoice.id === 'draft-preview' && amount > 0) {
      safeSessionStorage.setItem('liddy_pending_paypal_draft', JSON.stringify(invoice));
    }

    if (invoice.paymentStatus !== 'paid' && amount > 0 && paypalConfigured) {
      void paymentStatusHook.fetchUniqueOrderId(invoice.id === 'draft-preview', invoice);
    }
  }, [
    isOpen,
    invoice,
    amount,
    paypalCurrency,
    paypalConfigured,
    payoutConfig.paypalMerchantEmail,
    payoutConfig.payeeName,
    paymentStatusHook,
  ]);

  useEffect(() => {
    let active = true;
    if (!isOpen || !checkoutUrl || amount <= 0) {
      setQrDataUrl('');
      return;
    }

    generatePayPalBrandedQr(checkoutUrl, 340)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [isOpen, checkoutUrl, amount]);

  if (!isOpen) return null;

  const handleCopy = () => {
    if (!checkoutUrl) return;
    navigator.clipboard.writeText(checkoutUrl).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleQuickAmountSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(quickAmountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setQuickAmountError('Enter an amount greater than 0.');
      return;
    }
    setQuickAmountError(null);
    onApplyQuickAmount?.(Math.round(parsed * 100) / 100);
  };

  const persistPayeeFieldsIfSaved = useCallback(
    (nextPaypalId: string, nextPayeeName: string) => {
      if (invoice.id === 'draft-preview' || invoice.paymentStatus === 'paid') return;
      const cleanId = nextPaypalId.trim();
      const cleanName = nextPayeeName.trim();
      if (cleanId !== (invoice.paypalId || '').trim() || cleanName !== (invoice.payeeName || '').trim()) {
        updateInvoice(invoice.id, {
          paypalId: cleanId || undefined,
          payeeName: cleanName || undefined,
        });
      }
    },
    [invoice.id, invoice.paymentStatus, invoice.paypalId, invoice.payeeName, updateInvoice]
  );

  const handleConfirmPayment = async () => {
    if (status === 'verifying' || isCompleted) return;
    persistPayeeFieldsIfSaved(paypalId, payeeName);
    const clean = txReference.trim();

    // If an active Orders v2 order exists for this payee and user left Ref blank or entered the Order ID, try auto-capture first
    if (
      !paypalIdChanged &&
      paypalConfigured &&
      paymentStatusHook.orderId &&
      (!clean || clean.toUpperCase() === paymentStatusHook.orderId.toUpperCase())
    ) {
      setTxError(null);
      setStatus('verifying');
      const cap = await paymentStatusHook.captureOrder(paymentStatusHook.orderId, {
        skipMarkPaid: true,
      });
      if (cap.ok) {
        completeSettlement(
          'PAYPAL',
          cap.captureId || paymentStatusHook.orderId,
          paymentStatusHook.orderId
        );
        return;
      }
      setStatus('pending');
      setTxError(
        clean
          ? cap.error || 'PayPal order has not been approved yet. Complete checkout first.'
          : 'Complete payment in the PayPal checkout window first, or enter your PayPal Transaction ID below.'
      );
      return;
    }

    if (!/^[A-Za-z0-9_-]{6,64}$/.test(clean) || /^([A-Za-z0-9])\1+$/.test(clean)) {
      setTxError(
        'Enter a valid 6–64 character PayPal Transaction ID or complete payment in the PayPal checkout window first.'
      );
      return;
    }

    setTxError(null);
    setStatus('verifying');
    window.setTimeout(() => {
      completeSettlement('PAYPAL', clean, !paypalIdChanged ? paymentStatusHook.orderId || undefined : undefined);
    }, 350);
  };

  const currencyMismatchNote =
    rawCurrency !== paypalCurrency &&
    !(rawCurrency === '$' && paypalCurrency === 'USD') &&
    !(rawCurrency === '€' && paypalCurrency === 'EUR') &&
    !(rawCurrency === '£' && paypalCurrency === 'GBP');

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-neutral-950/45 dark:bg-black/65 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#121215] rounded-[32px] max-w-lg w-full p-8 shadow-2xl border border-neutral-200/80 dark:border-neutral-800 flex flex-col relative overflow-hidden text-neutral-900 dark:text-white my-auto animate-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header (mirrors UPIPaymentModal) */}
        <div className="flex items-center justify-between pb-4 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#003087] text-white flex items-center justify-center font-extrabold text-xs tracking-tight shrink-0">
              Pay<span className="text-sky-300">Pal</span>
            </div>
            <div>
              <h3 className="text-xl font-extrabold tracking-tight">Verified PayPal Payment</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Scan QR with PayPal app or open checkout to pay payee directly
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PayPal payment modal"
            className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-500 dark:text-neutral-400 flex items-center justify-center transition-colors text-xs font-bold cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* QR Code and Payment Details */}
        <div className="py-6 flex flex-col items-center text-center space-y-4">
          <div className="bg-white p-4 rounded-3xl border border-neutral-200/80 shadow-xs">
            {amount <= 0 ? (
              <div className="w-52 h-52 flex flex-col items-center justify-center text-xs text-neutral-500 p-4 gap-2 text-center">
                <span>Enter an invoice amount below to generate this PayPal QR code.</span>
              </div>
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`PayPal QR Code for ${invoice.invoiceNumber}`}
                className="w-52 h-52 rounded-2xl object-contain"
              />
            ) : paymentStatusHook.orderLoading ? (
              <div className="w-52 h-52 flex flex-col items-center justify-center text-xs text-neutral-500 p-4 gap-2 text-center">
                <div className="w-5 h-5 border-2 border-[#0070BA] border-t-transparent rounded-full animate-spin" />
                <span>Generating PayPal checkout QR...</span>
              </div>
            ) : (
              <div className="w-52 h-52 flex flex-col items-center justify-center text-xs text-neutral-500 p-4 gap-2 text-center">
                <span>Enter your receiving PayPal ID below to generate this invoice QR code.</span>
              </div>
            )}
          </div>

          {amount <= 0 && onApplyQuickAmount && (
            <form onSubmit={handleQuickAmountSubmit} className="w-full space-y-2 text-left">
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={quickAmountInput}
                  onChange={(e) => {
                    setQuickAmountInput(e.target.value);
                    if (quickAmountError) setQuickAmountError(null);
                  }}
                  placeholder={`Enter amount in ${rawCurrency} (e.g. 120.00)`}
                  className="flex-1 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:ring-2 focus:ring-[#0070BA]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#003087] hover:bg-[#002569] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Apply Amount &rarr;
                </button>
              </div>
              {quickAmountError && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {quickAmountError}
                </p>
              )}
            </form>
          )}

          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 font-mono">
              Payable Amount
            </div>
            <div className="text-3xl font-extrabold font-mono tabular-nums mt-0.5 tracking-tight">
              {amount.toFixed(2)} {rawCurrency}
            </div>
            {currencyMismatchNote && (
              <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 mt-0.5">
                PayPal Checkout settles in {paypalCurrency}
              </div>
            )}
          </div>

          {/* Receiver PayPal ID & Name Configuration */}
          <div className="w-full bg-neutral-50 dark:bg-neutral-800/60 p-4 rounded-2xl text-left border border-neutral-100 dark:border-neutral-700 space-y-2">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-neutral-500 dark:text-neutral-400 font-medium font-mono text-[11px] truncate">
                Receiver PayPal ID{!paypalIdChanged && paymentStatusHook.orderId ? ` · Order ${paymentStatusHook.orderId}` : ''}:
              </span>
              {checkoutUrl && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline text-xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copied ? '✓ Copied Link' : 'Copy Payment Link'}
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={paypalId}
                onChange={(e) => {
                  const next = e.target.value;
                  setPaypalId(next);
                  onPayeeChange?.(next, payeeName);
                }}
                onBlur={() => persistPayeeFieldsIfSaved(paypalId, payeeName)}
                placeholder="billing@company.com or @handle"
                className="flex-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl px-3 py-1.5 text-xs font-mono font-medium focus:ring-2 focus:ring-[#0070BA] outline-none"
              />
              <input
                type="text"
                value={payeeName}
                onChange={(e) => {
                  const next = e.target.value;
                  setPayeeName(next);
                  onPayeeChange?.(paypalId, next);
                }}
                onBlur={() => persistPayeeFieldsIfSaved(paypalId, payeeName)}
                placeholder="Payee Name"
                className="w-32 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl px-3 py-1.5 text-xs font-medium focus:ring-2 focus:ring-[#0070BA] outline-none"
              />
            </div>
          </div>

          {/* Transaction / Order Verification Input */}
          <div className="w-full text-left space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 font-mono">
              PayPal Transaction ID or Reference
            </label>
            <input
              type="text"
              value={txReference}
              onChange={(e) => {
                setTxReference(e.target.value);
                if (txError) setTxError(null);
              }}
              placeholder={
                paymentStatusHook.orderId
                  ? 'Leave blank to auto-verify checkout tab, or enter Transaction ID'
                  : 'Enter PayPal Transaction ID from payment confirmation'
              }
              className="w-full bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs font-mono font-medium outline-none focus:ring-2 focus:ring-[#0070BA]"
            />
            {(txError || paymentStatusHook.orderError) && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {txError || paymentStatusHook.orderError}
              </p>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2">
          <div className="flex gap-3">
            {getSafeExternalHref(checkoutUrl) && amount > 0 ? (
              <a
                href={getSafeExternalHref(checkoutUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-3 px-4 rounded-xl bg-[#003087] hover:bg-[#002569] text-white text-xs font-bold transition-all text-center flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Open PayPal Checkout &rarr;</span>
              </a>
            ) : (
              <button
                type="button"
                disabled={paymentStatusHook.orderLoading || amount <= 0}
                onClick={() => void paymentStatusHook.fetchUniqueOrderId(true, invoice)}
                className="flex-1 py-3 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-bold transition-all text-center flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <span>
                  {paymentStatusHook.orderLoading
                    ? 'Preparing Checkout...'
                    : 'Open PayPal Checkout'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleConfirmPayment()}
              disabled={status === 'verifying' || isCompleted || amount <= 0}
              className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {status === 'verifying' ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  <span>Verifying PayPal...</span>
                </>
              ) : isCompleted ? (
                <span>✓ Settlement Verified</span>
              ) : (
                <span>Verify &amp; Settle &rarr;</span>
              )}
            </button>
          </div>
          <p className="text-[10px] text-neutral-400 text-center font-mono">
            PayPal Direct Checkout &middot; Branded QR &amp; Reference Verification
          </p>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default PayPalPaymentModal;
