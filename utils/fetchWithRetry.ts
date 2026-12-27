export interface FetchRetryOptions {
  /** Maximum total attempts including the initial request (default: 3). */
  maxAttempts?: number;
  /** Base backoff delay in ms before jitter (default: 350). */
  baseDelayMs?: number;
  /** Cap for Retry-After header and computed backoff in ms (default: 4000). */
  maxDelayMs?: number;
  /** Retry 502/503/504 in addition to 429 (default: true). */
  retryServerErrors?: boolean;
}

const TRANSIENT_SERVER_STATUSES = new Set([502, 503, 504]);

function parseRetryAfterMs(headerValue: string | null, maxDelayMs: number): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(maxDelayMs, Math.max(150, Math.round(seconds * 1000)));
    }
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(maxDelayMs, Math.max(150, delta));
  }
  return null;
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(signal?.reason || new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Bounded exponential-backoff fetch wrapper that automatically recovers from
 * transient HTTP 429 rate-limit and 502/503/504 responses without flooding the server.
 */
export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const maxAttempts = Math.max(1, Math.min(5, options.maxAttempts ?? 4));
  const baseDelayMs = Math.max(100, options.baseDelayMs ?? 300);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 4500);
  const retryServerErrors = options.retryServerErrors !== false;

  let lastResponse: Response | null = null;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(input, init);
      const isRateLimited = response.status === 429;
      const isTransientServer = retryServerErrors && TRANSIENT_SERVER_STATUSES.has(response.status);

      if ((!isRateLimited && !isTransientServer) || attempt >= maxAttempts) {
        return response;
      }

      lastResponse = response;
      const retryAfterMs = parseRetryAfterMs(response.headers.get('Retry-After'), maxDelayMs);
      const computedBackoff = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
      const jitter = Math.floor(Math.random() * 180);
      const waitMs = retryAfterMs ?? Math.min(maxDelayMs, computedBackoff + jitter);

      // Drain body cleanly before retrying so sockets can be reused
      await response.text().catch(() => {});
      await sleep(waitMs, init?.signal);
    } catch (err: any) {
      if (err?.name === 'AbortError' || init?.signal?.aborted) {
        throw err;
      }
      lastError = err;
      if (attempt >= maxAttempts) {
        if (lastResponse) return lastResponse;
        throw err;
      }
      const computedBackoff = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
      const jitter = Math.floor(Math.random() * 160);
      await sleep(Math.min(maxDelayMs, computedBackoff + jitter), init?.signal);
    }
  }

  if (lastResponse) return lastResponse;
  throw lastError || new Error('Network request failed after retries.');
}
