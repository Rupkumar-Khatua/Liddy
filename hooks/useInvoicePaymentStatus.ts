import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Invoice } from '../types';
import { useFinMind } from '../context/FinMindContext';

export interface InvoicePaymentStatusHook {
  status: Invoice['paymentStatus'];
  isPaid: boolean;
  isPending: boolean;
  paypalCurrency: string;
  paypalConfigured: boolean;
  orderId: string | null;
  approveUrl: string | null;
  orderLoading: boolean;
  orderError: string | null;
  processing: boolean;
  captureRef: string | null;
  fetchUniqueOrderId: (forceFresh?: boolean, targetInvoice?: Invoice) => Promise<string | null>;
  captureOrder: (
    paypalOrderId: string,
    opts?: { skipMarkPaid?: boolean }
  ) => Promise<{
    ok: boolean;
    captureId?: string;
    issue?: string;
    error?: string;
  }>;
  markPaid: (method?: string, referenceCode?: string, paypalOrderId?: string) => void;
  clearError: () => void;
}

export function resolveCurrencyCodeForSymbol(symbol?: string, _region?: string): string {
  const cur = String(symbol || '').trim();
  const upper = cur.toUpperCase();
  if (cur === '€' || upper === 'EUR') return 'EUR';
  if (cur === '£' || upper === 'GBP') return 'GBP';
  if (cur === '¥' || upper === 'JPY') return 'JPY';
  if (cur === 'A$' || upper === 'AUD') return 'AUD';
  if (cur === 'C$' || upper === 'CAD') return 'CAD';
  if (cur === 'S$' || upper === 'SGD') return 'SGD';
  if (upper === 'CHF') return 'CHF';
  if (cur === 'NZ$' || upper === 'NZD') return 'NZD';
  if (upper === 'HKD' || cur === 'HK$') return 'HKD';
  if (upper === 'SEK' || cur === 'KR') return 'SEK';
  if (cur === 'MX$' || upper === 'MXN') return 'MXN';
  if (cur === 'R$' || upper === 'BRL') return 'BRL';
  if (upper === 'MYR' || cur === 'RM') return 'MYR';
  if (cur === '₱' || upper === 'PHP') return 'PHP';
  if (upper === 'THB' || cur === '฿') return 'THB';
  // PayPal Orders v2 smart checkout settles INR/unknown symbols cleanly in USD
  return 'USD';
}

export function useInvoicePaymentStatus(
  invoice: Invoice | null,
  options?: { autoFetchOrder?: boolean }
): InvoicePaymentStatusHook {
  const { paymentRegion, payoutConfig, markInvoicePaid, updateInvoice } = useFinMind();
  const autoFetchOrder = options?.autoFetchOrder !== false;

  const [orderId, setOrderId] = useState<string | null>(() => invoice?.paypalOrderId || null);
  const [approveUrl, setApproveUrl] = useState<string | null>(null);
  const [orderLoading, setOrderLoading] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [captureRef, setCaptureRef] = useState<string | null>(null);

  const inFlightPromisesRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const attemptedInvoiceKeysRef = useRef<Set<string>>(new Set());
  const verifiedOrderIdsRef = useRef<Set<string>>(new Set());
  const approveUrlsByOrderRef = useRef<Map<string, string>>(new Map());

  const status: Invoice['paymentStatus'] = invoice?.paymentStatus || 'unpaid';
  const isPaid = status === 'paid';
  const isPending = !isPaid;

  const effectiveCurrencySymbol = invoice?.currency || (paymentRegion === 'IN' ? '₹' : '$');
  const paypalCurrency = useMemo(
    () => resolveCurrencyCodeForSymbol(effectiveCurrencySymbol, paymentRegion),
    [effectiveCurrencySymbol, paymentRegion]
  );

  const paypalConfigured = Boolean(payoutConfig.paypalEnabled && payoutConfig.paypalClientId);

  const draftChangeKey =
    invoice?.id === 'draft-preview'
      ? `${invoice.grandTotal}:${invoice.currency || ''}`
      : '';

  useEffect(() => {
    const nextOrder = invoice?.paypalOrderId || null;
    setOrderId(nextOrder);
    setApproveUrl(nextOrder ? approveUrlsByOrderRef.current.get(nextOrder) || null : null);
    setOrderError(null);
    setProcessing(false);
    setCaptureRef(null);
  }, [invoice?.id, invoice?.paypalOrderId, draftChangeKey]);

  const fetchUniqueOrderId = useCallback(
    async (forceFresh = false, targetInvoice?: Invoice): Promise<string | null> => {
      const activeInv = targetInvoice || invoice;
      if (!activeInv || activeInv.paymentStatus === 'paid') return null;

      const candidateExisting = !forceFresh ? activeInv.paypalOrderId || orderId : null;
      if (
        !forceFresh &&
        candidateExisting &&
        verifiedOrderIdsRef.current.has(candidateExisting)
      ) {
        const cachedApprove = approveUrlsByOrderRef.current.get(candidateExisting) || null;
        setOrderId(candidateExisting);
        if (cachedApprove) setApproveUrl(cachedApprove);
        return candidateExisting;
      }

      if (forceFresh && candidateExisting) {
        verifiedOrderIdsRef.current.delete(candidateExisting);
        approveUrlsByOrderRef.current.delete(candidateExisting);
      }

      const amount = Number(activeInv.grandTotal) || 0;
      if (amount <= 0) {
        setOrderError('Invoice total must be greater than zero to initialize PayPal checkout.');
        return null;
      }

      const flightKey = activeInv.id;
      const existingFlight = inFlightPromisesRef.current.get(flightKey);
      if (existingFlight && !forceFresh) {
        return existingFlight;
      }

      const requestPromise = (async (): Promise<string | null> => {
        setOrderLoading(true);
        setOrderError(null);
        try {
          const resolvedPayeeEmail =
            activeInv.paypalId?.trim() || payoutConfig.paypalMerchantEmail?.trim() || undefined;
          const currCode = resolveCurrencyCodeForSymbol(
            activeInv.currency || effectiveCurrencySymbol,
            paymentRegion
          );
          const resolvedRegion =
            activeInv.paymentRegion ||
            (currCode !== 'USD' ||
            (activeInv.currency &&
              activeInv.currency !== '₹' &&
              activeInv.currency.toUpperCase() !== 'INR')
              ? 'INTL'
              : paymentRegion);
          const resp = await fetch('/api/payments/paypal/create-invoice-order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              invoiceId: activeInv.id,
              invoiceNumber: activeInv.invoiceNumber,
              amount,
              currency: currCode,
              currencySymbol: activeInv.currency || effectiveCurrencySymbol,
              paymentRegion: resolvedRegion,
              clientName: activeInv.clientName,
              payeeEmail: resolvedPayeeEmail,
              existingOrderId: !forceFresh ? candidateExisting || undefined : undefined,
              forceFresh,
            }),
          });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok || !data.orderId) {
            const msg = data.error || 'Unable to fetch unique PayPal order ID.';
            setOrderError(msg);
            return null;
          }
          const uniqueOrderId = String(data.orderId);
          const nextApproveUrl = data.approveUrl ? String(data.approveUrl) : null;
          verifiedOrderIdsRef.current.add(uniqueOrderId);
          if (nextApproveUrl) {
            approveUrlsByOrderRef.current.set(uniqueOrderId, nextApproveUrl);
          }
          setOrderId(uniqueOrderId);
          setApproveUrl(nextApproveUrl);
          if (
            activeInv.id &&
            activeInv.id !== 'draft-preview' &&
            uniqueOrderId !== activeInv.paypalOrderId
          ) {
            updateInvoice(activeInv.id, { paypalOrderId: uniqueOrderId });
          }
          return uniqueOrderId;
        } catch (err: any) {
          setOrderError(err?.message || 'Network error initializing PayPal order.');
          return null;
        } finally {
          if (inFlightPromisesRef.current.get(flightKey) === requestPromise) {
            inFlightPromisesRef.current.delete(flightKey);
            setOrderLoading(false);
          }
        }
      })();

      inFlightPromisesRef.current.set(flightKey, requestPromise);
      return requestPromise;
    },
    [
      invoice,
      orderId,
      payoutConfig.paypalMerchantEmail,
      effectiveCurrencySymbol,
      paymentRegion,
      updateInvoice,
    ]
  );

  // Automatically fetch or validate a unique PayPal Order ID whenever an unpaid INTL/non-INR invoice is generated or opened
  useEffect(() => {
    if (!autoFetchOrder || !invoice) return;
    if (invoice.paymentStatus === 'paid') return;
    const invCurrency = String(invoice.currency || '').trim().toUpperCase();
    const isIntlInvoice =
      invoice.paymentRegion === 'INTL' ||
      (Boolean(invCurrency) && invCurrency !== '₹' && invCurrency !== 'INR') ||
      paymentRegion !== 'IN';
    if (!isIntlInvoice) return;
    if (invoice.id === 'draft-preview') return;
    if ((Number(invoice.grandTotal) || 0) <= 0) return;

    const invKey = `${invoice.id}:${invoice.paypalOrderId || 'none'}`;
    if (invoice.paypalOrderId && verifiedOrderIdsRef.current.has(invoice.paypalOrderId)) {
      setOrderId(invoice.paypalOrderId);
      setApproveUrl(approveUrlsByOrderRef.current.get(invoice.paypalOrderId) || null);
      return;
    }
    if (attemptedInvoiceKeysRef.current.has(invKey)) return;

    attemptedInvoiceKeysRef.current.add(invKey);
    void fetchUniqueOrderId(false, invoice);
  }, [autoFetchOrder, invoice, paymentRegion, fetchUniqueOrderId]);

  const captureOrder = useCallback(
    async (
      paypalOrderId: string,
      opts?: { skipMarkPaid?: boolean }
    ): Promise<{ ok: boolean; captureId?: string; issue?: string; error?: string }> => {
      if (!invoice) return { ok: false, error: 'No active invoice.' };
      setProcessing(true);
      setOrderError(null);
      try {
        const resp = await fetch('/api/payments/paypal/capture-invoice-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: paypalOrderId,
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
          }),
        });
        const result = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const errMsg = result.error || 'PayPal capture verification failed.';
          setOrderError(errMsg);
          return { ok: false, issue: result.issue, error: errMsg };
        }
        const capId = String(result.captureId || paypalOrderId || '');
        setCaptureRef(capId);
        if (!opts?.skipMarkPaid && invoice.id !== 'draft-preview') {
          markInvoicePaid(invoice.id, 'PAYPAL', capId, paypalOrderId);
        }
        return { ok: true, captureId: capId };
      } catch (err: any) {
        const msg = err?.message || 'Unable to verify PayPal payment capture.';
        setOrderError(msg);
        return { ok: false, error: msg };
      } finally {
        setProcessing(false);
      }
    },
    [invoice, markInvoicePaid]
  );

  const markPaid = useCallback(
    (method = 'PAYPAL', referenceCode?: string, paypalOrderId?: string) => {
      if (!invoice) return;
      markInvoicePaid(invoice.id, method, referenceCode, paypalOrderId);
    },
    [invoice, markInvoicePaid]
  );

  const clearError = useCallback(() => setOrderError(null), []);

  return {
    status,
    isPaid,
    isPending,
    paypalCurrency,
    paypalConfigured,
    orderId,
    approveUrl,
    orderLoading,
    orderError,
    processing,
    captureRef,
    fetchUniqueOrderId,
    captureOrder,
    markPaid,
    clearError,
  };
}
