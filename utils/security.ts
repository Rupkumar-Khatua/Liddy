/**
 * Shared client-side security utilities:
 * - Cryptographically strong identifier and room-code generation
 * - Strict external URL protocol validation (http/https allowlist)
 */

export function generateSecureSuffix(length = 8): string {
  const safeLen = Math.max(4, Math.min(32, length));
  if (typeof globalThis !== 'undefined' && globalThis.crypto) {
    if (typeof globalThis.crypto.randomUUID === 'function' && safeLen >= 8) {
      return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, safeLen);
    }
    if (typeof globalThis.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(Math.ceil(safeLen / 2));
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, safeLen);
    }
  }
  return Date.now().toString(36).slice(-safeLen).padStart(safeLen, '0');
}

export function generateSecureId(prefix: string, suffixLength = 8): string {
  return `${prefix}${Date.now().toString(36)}_${generateSecureSuffix(suffixLength)}`;
}

export function generateSecureCode(
  length: number,
  alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
): string {
  const safeLen = Math.max(1, Math.min(64, length));
  const chars = alphabet.length > 0 ? alphabet : 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const maxValid = 256 - (256 % chars.length);
    const buf = new Uint8Array(safeLen * 2);
    while (result.length < safeLen) {
      globalThis.crypto.getRandomValues(buf);
      for (let i = 0; i < buf.length && result.length < safeLen; i++) {
        if (buf[i] < maxValid) {
          result += chars.charAt(buf[i] % chars.length);
        }
      }
    }
    return result;
  }
  const timeSeed = Date.now().toString(36).toUpperCase();
  for (let i = 0; i < safeLen; i++) {
    result += chars.charAt((timeSeed.charCodeAt(i % timeSeed.length) + i) % chars.length);
  }
  return result;
}

export function generateSecureDigits(min = 1000, max = 9999): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  const span = Math.max(1, hi - lo + 1);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return lo + (arr[0] % span);
  }
  return lo + (Date.now() % span);
}

export function getSafeExternalHref(
  rawUrl: unknown,
  options?: { allowMailto?: boolean }
): string | undefined {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'https:' || proto === 'http:') {
      return parsed.toString();
    }
    if (options?.allowMailto && proto === 'mailto:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}
