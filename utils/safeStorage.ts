const memoryLocal = new Map<string, string>();
const memorySession = new Map<string, string>();

function readFromNative(kind: 'local' | 'session', key: string): string | null {
  const fallbackMap = kind === 'local' ? memoryLocal : memorySession;
  if (typeof window === 'undefined') {
    return fallbackMap.get(key) ?? null;
  }
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    const val = store.getItem(key);
    if (val !== null) return val;
  } catch {
    // Storage partitioned or blocked in embedded iframe / privacy mode
  }
  return fallbackMap.get(key) ?? null;
}

function writeToNative(kind: 'local' | 'session', key: string, value: string): void {
  const fallbackMap = kind === 'local' ? memoryLocal : memorySession;
  fallbackMap.set(key, value);
  if (typeof window === 'undefined') return;
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    store.setItem(key, value);
  } catch {
    // Keep in-memory fallback when native storage throws SecurityError or QuotaExceededError
  }
}

function removeFromNative(kind: 'local' | 'session', key: string): void {
  const fallbackMap = kind === 'local' ? memoryLocal : memorySession;
  fallbackMap.delete(key);
  if (typeof window === 'undefined') return;
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    store.removeItem(key);
  } catch {
    // Ignore restricted storage errors
  }
}

function clearNative(kind: 'local' | 'session'): void {
  const fallbackMap = kind === 'local' ? memoryLocal : memorySession;
  fallbackMap.clear();
  if (typeof window === 'undefined') return;
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    store.clear();
  } catch {
    // Ignore restricted storage errors
  }
}

export const safeLocalStorage = {
  getItem: (key: string): string | null => readFromNative('local', key),
  setItem: (key: string, value: string): void => writeToNative('local', key, value),
  removeItem: (key: string): void => removeFromNative('local', key),
  clear: (): void => clearNative('local'),
};

export const safeSessionStorage = {
  getItem: (key: string): string | null => readFromNative('session', key),
  setItem: (key: string, value: string): void => writeToNative('session', key, value),
  removeItem: (key: string): void => removeFromNative('session', key),
  clear: (): void => clearNative('session'),
};
