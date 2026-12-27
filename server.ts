import express from 'express';
import crypto from 'crypto';
import dns from 'dns';
import fs from 'fs';
import http from 'http';
import net from 'net';
import nodemailer from 'nodemailer';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  Type,
  Modality,
  ThinkingLevel,
  Behavior,
  InteractionStatus,
  type LiveServerMessage,
  type FunctionDeclaration,
} from '@google/genai';
import { CURATED_FINANCE_SKILLS } from './services/agentExtensionsData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(process.cwd(), '.liddy_data');
const DATA_DIR_PREFIX = DATA_DIR.endsWith(path.sep) ? DATA_DIR : `${DATA_DIR}${path.sep}`;

function resolveSafeDataFile(fileName: string): string {
  const safeBase = path.basename(String(fileName || 'data.json')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(DATA_DIR, safeBase);
  if (!resolved.startsWith(DATA_DIR_PREFIX)) {
    throw new Error('Invalid server data file path.');
  }
  return resolved;
}

function cryptoSecureId(prefix: string, byteLen = 6): string {
  return `${prefix}${Date.now().toString(36)}_${crypto.randomBytes(Math.max(4, Math.min(16, byteLen))).toString('hex')}`;
}

function cryptoAlphaCode(len = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return out;
}

function stripDangerousKeys<T>(input: T, depth = 0): T {
  if (depth > 14 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item, depth + 1)) as unknown as T;
  }
  const cleanObj: Record<string, any> = {};
  for (const [key, value] of Object.entries(input as Record<string, any>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    cleanObj[key] = stripDangerousKeys(value, depth + 1);
  }
  return cleanObj as T;
}

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (typeof process.getuid === 'function' && process.getuid() === 0 && typeof fs.chownSync === 'function') {
      const rootStat = fs.statSync(process.cwd());
      if (rootStat.uid !== 0) {
        fs.chownSync(DATA_DIR, rootStat.uid, rootStat.gid);
      }
    }
  } catch (err) {
    console.warn('[DataDir] Unable to initialize .liddy_data directory:', err);
  }
}

function migrateRootJsonToDataDir(rootFileName: string, destFileName: string): string {
  ensureDataDir();
  const safeRootBase = path.basename(String(rootFileName || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const rootDir = path.resolve(process.cwd());
  const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
  const rootPath = path.resolve(rootDir, safeRootBase);
  const destPath = resolveSafeDataFile(destFileName);
  if (!rootPath.startsWith(rootPrefix)) {
    return destPath;
  }
  try {
    if (fs.existsSync(rootPath)) {
      if (!fs.existsSync(destPath)) {
        fs.copyFileSync(rootPath, destPath);
      }
      fs.unlinkSync(rootPath);
    }
  } catch (err) {
    console.warn(`[DataDir] Migration notice for ${safeRootBase}:`, err);
  }
  return destPath;
}

ensureDataDir();

function loadFirebaseServerMeta(): { apiKey: string; projectId: string; authDomain: string } {
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return {
        apiKey: String(parsed?.apiKey || process.env.VITE_FIREBASE_API_KEY || ''),
        projectId: String(parsed?.projectId || ''),
        authDomain: String(parsed?.authDomain || ''),
      };
    }
  } catch (err) {
    console.warn('[Firebase Server] Could not read firebase-applet-config.json:', err);
  }
  return { apiKey: process.env.VITE_FIREBASE_API_KEY || '', projectId: '', authDomain: '' };
}

const FIREBASE_SERVER_META = loadFirebaseServerMeta();
const FIREBASE_WEB_API_KEY = FIREBASE_SERVER_META.apiKey;
const FIREBASE_ALLOWED_HOSTS = new Set(
  [
    FIREBASE_SERVER_META.authDomain.toLowerCase(),
    FIREBASE_SERVER_META.projectId ? `${FIREBASE_SERVER_META.projectId.toLowerCase()}.web.app` : '',
    FIREBASE_SERVER_META.projectId ? `${FIREBASE_SERVER_META.projectId.toLowerCase()}.firebaseapp.com` : '',
  ].filter(Boolean)
);
const EXTRA_ALLOWED_ORIGINS = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

const UNSOLICITED_SERVER_BRAND_PATTERNS: RegExp[] = [
  /Compiled automatically by Liddy AI CFO Agent/gi,
  /Autonomous CFO Audit\s*&\s*Document Intelligence/gi,
  /LIDDY AI CFO\s*[|—-]\s*FINANCIAL INTELLIGENCE BRIEF/gi,
  /LIDDY AI CFO\s*[|—-]\s*CONTINUATION/gi,
  /Liddy Financial Workspace\s*[|—-]\s*Confidential Executive Report/gi,
  /\s*[·•-]\s*Liddy Vision Studio/gi,
  /via Liddy Vision Studio/gi,
  /Liddy Financial CSV Dashboard/gi,
  /Liddy Executive Financial Report/gi,
  /\bLiddy AI CFO\b/gi,
  /\bLiddy Vision Studio\b/gi,
];

function stripUnsolicitedServerBranding(raw: unknown): string {
  let out = String(raw ?? '');
  for (const pat of UNSOLICITED_SERVER_BRAND_PATTERNS) {
    out = out.replace(pat, '');
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

function sanitizeCleanLine(raw: unknown): string {
  let text = stripUnsolicitedServerBranding(raw);
  if (!text) return '';
  text = text
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[•·]+\s*/gm, '')
    .replace(/^\s*\*+\s+/gm, '')
    .replace(/```[a-zA-Z0-9_-]*\s*/g, '')
    .replace(/```/g, '');
  for (let i = 0; i < 3; i++) {
    text = text
      .replace(/\*{1,3}([^*\n]+?)\*{1,3}/g, '$1')
      .replace(/_{2,3}([^_\n]+?)_{2,3}/g, '$1')
      .replace(/`([^`\n]+?)`/g, '$1');
  }
  return text
    .replace(/\*/g, '')
    .replace(/^\s*[-_]{3,}\s*$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function sanitizeGeneratedProse(raw: unknown): string {
  const input = String(raw ?? '');
  if (!input.trim()) return '';
  const lines = input.split('\n');
  let inCode = false;
  const out: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(rawLine);
      continue;
    }
    if (trimmed.startsWith('|') && /^\|[\s:|-]+\|$/.test(trimmed)) {
      out.push(trimmed);
      continue;
    }
    if (/^[-*_]{3,}$/.test(trimmed)) {
      continue;
    }

    let line = stripUnsolicitedServerBranding(rawLine);
    const indent = line.match(/^\s*/)?.[0] || '';
    const body = line.slice(indent.length);
    const cleanInline = (s: string) => {
      let t = s;
      for (let i = 0; i < 3; i++) {
        t = t.replace(/\*{1,3}([^*\n]+?)\*{1,3}/g, '$1');
      }
      return t.replace(/\*/g, '');
    };

    if (/^\*+\s+/.test(body)) {
      line = `${indent}- ${cleanInline(body.replace(/^\*+\s+/, ''))}`;
    } else if (/^[-•·]\s+/.test(body)) {
      line = `${indent}- ${cleanInline(body.replace(/^[-•·]\s+/, ''))}`;
    } else if (/^#{1,6}\s+/.test(body)) {
      const m = body.match(/^#{1,6}\s+/)?.[0] || '';
      line = `${m}${cleanInline(body.slice(m.length))}`;
    } else {
      line = cleanInline(line);
    }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function maskSecret(val: unknown): string {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `••••${s.slice(-4)}`;
}

function sanitizePublicError(err: unknown, fallback: string): string {
  const raw = typeof err === 'string' ? err : (err as any)?.message ? String((err as any).message) : '';
  if (!raw) return fallback;
  const cleaned = raw
    .split('\n')[0]
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[redacted-key]')
    .replace(/\b(sk-|re_|hf_|pk_live_|rk_live_)[0-9A-Za-z_-]{8,}/g, '[redacted-token]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]')
    .replace(/[?&](key|token|secret|password)=[^&\s]+/gi, '?$1=[redacted]')
    .trim();
  return cleaned.slice(0, 240) || fallback;
}

const app = express();
app.set('trust proxy', 2);
app.disable('x-powered-by');
const server = http.createServer(app);

const BLOCKED_ROOT_FILES = new Set([
  '/server.ts',
  '/package.json',
  '/package-lock.json',
  '/bun.lock',
  '/tsconfig.json',
  '/vite.config.ts',
  '/vite-env.d.ts',
  '/eslint.config.js',
  '/firestore.rules',
  '/firebase-applet-config.json',
  '/firebase-blueprint.json',
  '/metadata.json',
  '/security.md',
  '/readme.md',
  '/walkthrough.md',
]);

// Top-of-app security barrier: block dotfiles, internal config stores, and sensitive project files before any static/Vite middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Permissions-Policy', 'microphone=*, camera=*, geolocation=*');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy',
    "base-uri 'self'; object-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://*.paypal.com https://*.paypalobjects.com https://accounts.google.com https://apis.google.com https://www.gstatic.com https://pagead2.googlesyndication.com https://partner.googleadservices.com https://translate.google.com https://translate.googleapis.com; worker-src 'self' blob:; media-src 'self' blob: data: https:; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https:; font-src 'self' data: https:; connect-src 'self' https: ws: wss: blob: data:; frame-src 'self' https://*.paypal.com https://*.sandbox.paypal.com https://*.paypalobjects.com https://accounts.google.com https:; form-action 'self' https://*.paypal.com https://*.sandbox.paypal.com;"
  );

  let decodedPath = req.path || '/';
  try {
    decodedPath = decodeURIComponent(decodedPath);
  } catch {
    return res.status(400).json({ error: 'Malformed request path.' });
  }
  const normalized = decodedPath.replace(/\\/g, '/').toLowerCase();
  const segments = normalized.split('/').filter(Boolean);

  const isViteDevDepCache =
    process.env.NODE_ENV !== 'production' &&
    normalized.startsWith('/node_modules/.vite/') &&
    !normalized.includes('..');

  const isViteDevModuleImport =
    process.env.NODE_ENV !== 'production' &&
    (normalized === '/firebase-applet-config.json' || normalized === '/readme.md') &&
    Object.prototype.hasOwnProperty.call(req.query || {}, 'import');

  const hasHiddenSegment =
    !isViteDevDepCache &&
    segments.some((seg) => seg.startsWith('.') && seg !== '.well-known');
  if (
    hasHiddenSegment ||
    normalized.includes('..') ||
    normalized.startsWith('/.liddy_data') ||
    normalized.startsWith('/skills/') ||
    normalized === '/skills' ||
    normalized.startsWith('/migrated_prompt_history') ||
    (!isViteDevModuleImport && BLOCKED_ROOT_FILES.has(normalized))
  ) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});

function isAllowedCorsOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const normalizedOrigin = parsed.origin;
    if (hostHeader && parsed.host === hostHeader) return true;
    const appUrl = process.env.APP_URL ? new URL(process.env.APP_URL).origin : '';
    if (appUrl && normalizedOrigin === appUrl) return true;
    if (EXTRA_ALLOWED_ORIGINS.has(normalizedOrigin)) return true;
    const hostname = parsed.hostname.toLowerCase();
    if (process.env.NODE_ENV !== 'production' && (hostname === 'localhost' || hostname === '127.0.0.1')) {
      return true;
    }
    if (parsed.protocol === 'https:' && FIREBASE_ALLOWED_HOSTS.has(hostname)) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

app.use('/api', (req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : undefined;
  if (origin) {
    if (!isAllowedCorsOrigin(origin, hostHeader)) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return res.status(403).json({ error: 'Cross-origin request rejected.' });
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

interface AdaptiveLimitEntry {
  limit: number;
  lastScaledAt: number;
  lastActiveAt: number;
  scaleCount: number;
}

const ADAPTIVE_THRESHOLD = 0.75;
const ADAPTIVE_GROWTH_FACTOR = 2;
const ADAPTIVE_MAX_MULTIPLIER = 4;
const ADAPTIVE_SCALE_COOLDOWN_MS = 2_000;
const ADAPTIVE_DECAY_IDLE_MS = 5 * 60_000;
const ADAPTIVE_MAX_ENTRIES = 6000;

const rateLimitBuckets = new Map<string, number[]>();
const adaptiveLimitState = new Map<string, AdaptiveLimitEntry>();
const rateLimitTierSummary = new Map<
  string,
  { bucketName: string; baseLimit: number; maxLimit: number; peakLimit: number; windowMs: number; scaleEvents: number }
>();

function resolveAdaptiveLimit(
  key: string,
  bucketName: string,
  baseLimit: number,
  maxLimit: number,
  currentCount: number,
  now: number
): { limit: number; autoScaled: boolean } {
  let entry = adaptiveLimitState.get(key);
  if (!entry) {
    entry = { limit: baseLimit, lastScaledAt: 0, lastActiveAt: now, scaleCount: 0 };
  } else if (now - entry.lastActiveAt > ADAPTIVE_DECAY_IDLE_MS && entry.limit > baseLimit) {
    entry.limit = Math.max(baseLimit, Math.floor(entry.limit / ADAPTIVE_GROWTH_FACTOR));
  }
  entry.lastActiveAt = now;

  // Automatically expand capacity whenever usage approaches the current limit (75%+).
  if (
    currentCount >= Math.floor(entry.limit * ADAPTIVE_THRESHOLD) &&
    entry.limit < maxLimit &&
    (now - entry.lastScaledAt >= ADAPTIVE_SCALE_COOLDOWN_MS || currentCount >= entry.limit)
  ) {
    const nextLimit = Math.min(maxLimit, Math.ceil(entry.limit * ADAPTIVE_GROWTH_FACTOR));
    if (nextLimit > entry.limit) {
      entry.limit = nextLimit;
      entry.lastScaledAt = now;
      entry.scaleCount += 1;
      const tier = rateLimitTierSummary.get(bucketName);
      if (tier) {
        tier.peakLimit = Math.max(tier.peakLimit, nextLimit);
        tier.scaleEvents += 1;
      }
      console.log(
        `[AdaptiveRateLimit] Expanded "${bucketName}" limit to ${nextLimit} (base=${baseLimit}, cap=${maxLimit})`
      );
    }
  }

  adaptiveLimitState.set(key, entry);
  if (adaptiveLimitState.size > ADAPTIVE_MAX_ENTRIES) {
    for (const [k, st] of adaptiveLimitState.entries()) {
      if (now - st.lastActiveAt > ADAPTIVE_DECAY_IDLE_MS) adaptiveLimitState.delete(k);
    }
  }
  return { limit: entry.limit, autoScaled: entry.limit > baseLimit };
}

function resolveClientIp(req: express.Request): string {
  const forwardedHeader = req.headers['x-forwarded-for'];
  const forwardedList = Array.isArray(forwardedHeader)
    ? forwardedHeader.join(',').split(',')
    : typeof forwardedHeader === 'string'
      ? forwardedHeader.split(',')
      : [];
  const firstForwarded = forwardedList.map((s) => s.trim()).find(Boolean);
  const rawIp = firstForwarded || req.ip || req.socket?.remoteAddress || 'unknown';
  return String(rawIp).replace(/^::ffff:/, '').trim() || 'unknown';
}

function resolveRateLimitKey(req: express.Request): string {
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  if (authHeader.startsWith('Bearer ') && authHeader.length > 24) {
    const tokenHash = crypto.createHash('sha256').update(authHeader.slice(7)).digest('hex').slice(0, 16);
    return `uid:${tokenHash}`;
  }
  return `ip:${resolveClientIp(req)}`;
}

function createIpRateLimiter(
  bucketName: string,
  baseMaxRequests: number,
  windowMs: number,
  maxMultiplier = ADAPTIVE_MAX_MULTIPLIER
) {
  const maxCeiling = baseMaxRequests * maxMultiplier;
  rateLimitTierSummary.set(bucketName, {
    bucketName,
    baseLimit: baseMaxRequests,
    maxLimit: maxCeiling,
    peakLimit: baseMaxRequests,
    windowMs,
    scaleEvents: 0,
  });

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const actor = resolveRateLimitKey(req);
    const key = `${bucketName}:${actor}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const history = (rateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);
    const oldest = history[0] || now;
    const resetEpochSec = Math.ceil((oldest + windowMs) / 1000);

    const { limit: effectiveLimit, autoScaled } = resolveAdaptiveLimit(
      key,
      bucketName,
      baseMaxRequests,
      maxCeiling,
      history.length,
      now
    );

    res.setHeader('X-RateLimit-Limit', String(effectiveLimit));
    res.setHeader(
      'X-RateLimit-Remaining',
      String(Math.max(0, effectiveLimit - history.length - (history.length < effectiveLimit ? 1 : 0)))
    );
    res.setHeader('X-RateLimit-Reset', String(resetEpochSec));
    if (autoScaled) {
      res.setHeader('X-RateLimit-AutoScaled', '1');
    }

    if (history.length >= effectiveLimit) {
      res.setHeader('Retry-After', String(Math.min(2, Math.max(1, Math.ceil(windowMs / 60_000)))));
      return res.status(429).json({
        error: 'Temporary peak capacity reached. Please retry in a moment.',
        retryAfterSec: 1,
      });
    }
    history.push(now);
    rateLimitBuckets.set(key, history);
    if (rateLimitBuckets.size > ADAPTIVE_MAX_ENTRIES) {
      for (const [k, stamps] of rateLimitBuckets.entries()) {
        if (!stamps.some((ts) => ts > cutoff)) rateLimitBuckets.delete(k);
      }
    }
    next();
  };
}

const apiRateLimiter = createIpRateLimiter('api_general', 600, 60_000);
const strictAuthPaymentLimiter = createIpRateLimiter('api_strict', 120, 60_000);
const adminRateLimiter = createIpRateLimiter('api_admin', 180, 60_000);
const analyticsRateLimiter = createIpRateLimiter('api_analytics', 240, 60_000);
const aiRateLimiter = createIpRateLimiter('api_ai', 180, 60_000);
const expensiveAiRateLimiter = createIpRateLimiter('api_ai_heavy', 60, 60_000);

app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path === '/geo/region' || req.path === '/geo/currency') return next();
  return apiRateLimiter(req, res, next);
});
app.use('/api/payments', (req, res, next) => {
  if (req.method === 'GET' && req.path === '/payout-config/public') return next();
  return strictAuthPaymentLimiter(req, res, next);
});
app.use('/api/access', (req, res, next) => {
  if (req.method === 'GET' && req.path === '/status') return next();
  return strictAuthPaymentLimiter(req, res, next);
});
app.use('/api/ops', strictAuthPaymentLimiter);
app.use('/api/admin', adminRateLimiter);
app.use('/api/analytics', analyticsRateLimiter);
app.use('/api/gemini', aiRateLimiter);
app.use(
  [
    '/api/gemini/image-jobs',
    '/api/gemini/generate-image',
    '/api/gemini/edit-image',
    '/api/gemini/tts',
    '/api/gemini/voice-memo',
    '/api/gemini/automation',
  ],
  expensiveAiRateLimiter
);
app.use('/api/mcp', aiRateLimiter);

// Reject oversized JSON payloads on control/admin/billing endpoints (AI multimodal endpoints allow up to 25MB)
app.use(
  ['/api/payments', '/api/admin', '/api/analytics', '/api/access', '/api/ops', '/api/adsense', '/api/mcp'],
  express.json({
    limit: '512kb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// Enable JSON payloads up to 25MB for multimodal OCR/AI routes and preserve rawBody
app.use(
  express.json({
    limit: '25mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// Recursively strip prototype-pollution keys from all parsed JSON bodies
app.use((req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = stripDangerousKeys(req.body);
  }
  next();
});

// ==========================================
// GEMINI CLIENT & QUOTA CIRCUIT BREAKER
// ==========================================
const PLATFORM_OWNER_EMAIL = 'rupk03793@gmail.com';
const SERVER_BOOT_TIME = Date.now();

let cachedMainAi: { key: string; client: GoogleGenAI } | null = null;
let cachedLiveAi: { key: string; client: GoogleGenAI } | null = null;

const getAiClient = () => {
  const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    console.warn('[Gemini Server] Warning: GEMINI_API_KEY / API_KEY is not configured.');
  }
  if (!cachedMainAi || cachedMainAi.key !== apiKey) {
    cachedMainAi = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
          timeout: 24000,
        },
      }),
    };
  }
  return cachedMainAi.client;
};

// Live API (BidiGenerateContent) requires v1beta
const getLiveAiClient = () => {
  const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || '';
  if (!cachedLiveAi || cachedLiveAi.key !== apiKey) {
    cachedLiveAi = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedLiveAi.client;
};

let quotaCooldownUntil = 0;
let hydrogenSlowUntil = 0;
let hydrogenCooldownUntil = 0;

function isQuotaError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const status = err?.status || err?.code;
  return status === 429 || msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota');
}

function isDeadlineOrTimeoutError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const status = err?.status || err?.code;
  return (
    status === 504 ||
    msg.includes('504') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('deadline expired') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    err?.name === 'TimeoutError' ||
    err?.name === 'AbortError'
  );
}

export function shouldSkipGeminiCall(): boolean {
  if (!(process.env.API_KEY || process.env.GEMINI_API_KEY)) return true;
  return Date.now() < quotaCooldownUntil;
}

function markHydrogenUnavailable(err: any) {
  const now = Date.now();
  if (isQuotaError(err)) {
    const wasActive = now < hydrogenCooldownUntil;
    hydrogenCooldownUntil = Math.max(hydrogenCooldownUntil, now + 10 * 60 * 1000);
    if (!wasActive) {
      console.info('[Gemini Failover] gemini-4-hydrogen quota reached; routing requests to gemini-3.5-flash-lite for 10m.');
    }
  } else if (isDeadlineOrTimeoutError(err)) {
    const wasSlow = now < hydrogenSlowUntil;
    hydrogenSlowUntil = Math.max(hydrogenSlowUntil, now + 60 * 1000);
    if (!wasSlow) {
      console.info('[Gemini Failover] gemini-4-hydrogen timed out; routing requests to gemini-3.5-flash-lite for 60s.');
    }
  }
}

async function generateWithHydrogenFailover(
  ai: GoogleGenAI,
  params: {
    contents: any;
    config?: Record<string, any>;
    timeoutMs?: number;
  }
) {
  const timeoutMs = params.timeoutMs ?? 12000;
  const skipHydrogen = Date.now() < hydrogenCooldownUntil || Date.now() < hydrogenSlowUntil;

  if (!skipHydrogen) {
    try {
      const hydrogenConfig: Record<string, any> = {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        ...(params.config || {}),
        abortSignal: AbortSignal.timeout(timeoutMs),
      };
      return await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: params.contents,
        config: hydrogenConfig,
      });
    } catch (err: any) {
      if (!isQuotaError(err) && !isDeadlineOrTimeoutError(err) && Number(err?.status || 0) !== 503) {
        throw err;
      }
      markHydrogenUnavailable(err);
    }
  }

  const liteConfig: Record<string, any> = {
    ...(params.config || {}),
    thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
    abortSignal: AbortSignal.timeout(Math.max(timeoutMs, 14000)),
  };

  return await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: params.contents,
    config: liteConfig,
  });
}

async function generateStreamWithHydrogenFailover(
  ai: GoogleGenAI,
  params: {
    contents: any;
    config?: Record<string, any>;
    timeoutMs?: number;
  }
) {
  const timeoutMs = params.timeoutMs ?? 12000;
  const skipHydrogen = Date.now() < hydrogenCooldownUntil || Date.now() < hydrogenSlowUntil;

  if (!skipHydrogen) {
    try {
      const hydrogenConfig: Record<string, any> = {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        ...(params.config || {}),
        abortSignal: AbortSignal.timeout(timeoutMs),
      };
      return await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents: params.contents,
        config: hydrogenConfig,
      });
    } catch (err: any) {
      if (!isQuotaError(err) && !isDeadlineOrTimeoutError(err) && Number(err?.status || 0) !== 503) {
        throw err;
      }
      markHydrogenUnavailable(err);
    }
  }

  const liteConfig: Record<string, any> = {
    ...(params.config || {}),
    thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
    abortSignal: AbortSignal.timeout(Math.max(timeoutMs, 15000)),
  };

  return await ai.models.generateContentStream({
    model: 'gemini-3.5-flash-lite',
    contents: params.contents,
    config: liteConfig,
  });
}

// ==========================================
// SERVER TELEMETRY, INCIDENTS & ADMIN CONTROLS
// ==========================================
type IncidentSubsystem = 'AI' | 'Payments' | 'Markets' | 'WebSockets' | 'Auth' | 'Client' | 'Server';
type IncidentSeverity = 'critical' | 'error' | 'warning';

interface ServerIncidentRecord {
  id: string;
  timestamp: string;
  severity: IncidentSeverity;
  subsystem: IncidentSubsystem;
  source: string;
  statusCode: number;
  message: string;
  status: 'open' | 'acknowledged' | 'resolved';
  occurrences: number;
}

interface ApiEndpointMetric {
  routeKey: string;
  method: string;
  path: string;
  subsystem: IncidentSubsystem | 'Analytics' | 'Admin' | 'Mail';
  totalCalls: number;
  successCount: number;
  errorCount: number;
  totalLatencyMs: number;
  lastLatencyMs: number;
  lastStatus: number | null;
  lastCalledAt: string | null;
  lastError: string | null;
}

interface ServiceControlState {
  aiVision: boolean;
  aiAssistant: boolean;
  paymentsGateway: boolean;
  marketStream: boolean;
  collabRooms: boolean;
  liveVoice: boolean;
  maintenanceBanner: string;
  updatedAt: string;
}

const serviceControls: ServiceControlState = {
  aiVision: true,
  aiAssistant: true,
  paymentsGateway: true,
  marketStream: true,
  collabRooms: true,
  liveVoice: true,
  maintenanceBanner: '',
  updatedAt: new Date().toISOString(),
};

const runtimeIncidents: ServerIncidentRecord[] = [];
const apiMetricsMap = new Map<string, ApiEndpointMetric>();

function classifySubsystem(reqPath: string): ApiEndpointMetric['subsystem'] {
  if (reqPath.startsWith('/api/admin')) return 'Admin';
  if (reqPath.startsWith('/api/payments')) return 'Payments';
  if (reqPath.startsWith('/api/markets')) return 'Markets';
  if (reqPath.startsWith('/api/gemini')) return 'AI';
  if (reqPath.startsWith('/api/analytics')) return 'Analytics';
  if (reqPath.startsWith('/api/mail')) return 'Mail';
  return 'Server';
}

const KNOWN_API_ENDPOINTS: Array<{ method: string; path: string; subsystem: ApiEndpointMetric['subsystem'] }> = [
  { method: 'GET', path: '/api/health', subsystem: 'Server' },
  { method: 'GET', path: '/api/geo/currency', subsystem: 'Server' },
  { method: 'GET', path: '/api/adsense/config/public', subsystem: 'Admin' },
  { method: 'GET', path: '/api/adsense/config', subsystem: 'Admin' },
  { method: 'POST', path: '/api/adsense/config', subsystem: 'Admin' },
  { method: 'GET', path: '/api/markets/snapshot', subsystem: 'Markets' },
  { method: 'POST', path: '/api/analytics/event', subsystem: 'Analytics' },
  { method: 'GET', path: '/api/analytics/summary', subsystem: 'Analytics' },
  { method: 'GET', path: '/api/analytics/organizations', subsystem: 'Analytics' },
  { method: 'POST', path: '/api/analytics/organizations', subsystem: 'Analytics' },
  { method: 'GET', path: '/api/payments/payout-config', subsystem: 'Payments' },
  { method: 'GET', path: '/api/payments/payout-config/public', subsystem: 'Payments' },
  { method: 'POST', path: '/api/payments/payout-config', subsystem: 'Payments' },
  { method: 'GET', path: '/api/payments/methods', subsystem: 'Payments' },
  { method: 'POST', path: '/api/payments/create-intent', subsystem: 'Payments' },
  { method: 'POST', path: '/api/payments/paypal/create-order', subsystem: 'Payments' },
  { method: 'POST', path: '/api/payments/paypal/capture-order', subsystem: 'Payments' },
  { method: 'POST', path: '/api/payments/receipt-email', subsystem: 'Payments' },
  { method: 'GET', path: '/api/payments/history', subsystem: 'Payments' },
  { method: 'GET', path: '/api/payments/my-history', subsystem: 'Payments' },
  { method: 'GET', path: '/api/billing/entitlement', subsystem: 'Payments' },
  { method: 'GET', path: '/api/notifications/config/public', subsystem: 'Mail' },
  { method: 'GET', path: '/api/admin/notifications-config', subsystem: 'Admin' },
  { method: 'POST', path: '/api/admin/notifications-config', subsystem: 'Admin' },
  { method: 'POST', path: '/api/admin/notifications/test', subsystem: 'Admin' },
  { method: 'POST', path: '/api/gemini/vision-mindmap', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/vision-slides', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/generate-image', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/image-jobs', subsystem: 'AI' },
  { method: 'GET', path: '/api/gemini/image-jobs/:jobId', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/image-jobs/:jobId/fallback', subsystem: 'AI' },
  { method: 'GET', path: '/api/ai/image-config/public', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/enhance-prompt', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/agent', subsystem: 'AI' },
  { method: 'GET', path: '/api/skills/search', subsystem: 'AI' },
  { method: 'POST', path: '/api/mcp/inspect', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/receipt', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/automation', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/tts', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/voice-memo', subsystem: 'AI' },
  { method: 'GET', path: '/api/gemini/market-news', subsystem: 'Markets' },
  { method: 'POST', path: '/api/gemini/search-news', subsystem: 'Markets' },
  { method: 'POST', path: '/api/gemini/search-ticker', subsystem: 'Markets' },
  { method: 'POST', path: '/api/gemini/generate-invoice', subsystem: 'AI' },
  { method: 'POST', path: '/api/gemini/perfect-invoice', subsystem: 'AI' },
  { method: 'GET', path: '/api/admin/system-state', subsystem: 'Admin' },
  { method: 'POST', path: '/api/admin/service-controls', subsystem: 'Admin' },
  { method: 'POST', path: '/api/admin/actions', subsystem: 'Admin' },
  { method: 'GET', path: '/api/admin/payout-config', subsystem: 'Admin' },
  { method: 'POST', path: '/api/admin/payout-config', subsystem: 'Admin' },
  { method: 'GET', path: '/api/admin/ai-image-config', subsystem: 'Admin' },
  { method: 'POST', path: '/api/admin/ai-image-config', subsystem: 'Admin' },
  { method: 'POST', path: '/api/admin/ai-image-probe', subsystem: 'Admin' },
  { method: 'POST', path: '/api/ops/report-error', subsystem: 'Server' },
];

for (const ep of KNOWN_API_ENDPOINTS) {
  const key = `${ep.method} ${ep.path}`;
  apiMetricsMap.set(key, {
    routeKey: key,
    method: ep.method,
    path: ep.path,
    subsystem: ep.subsystem,
    totalCalls: 0,
    successCount: 0,
    errorCount: 0,
    totalLatencyMs: 0,
    lastLatencyMs: 0,
    lastStatus: null,
    lastCalledAt: null,
    lastError: null,
  });
}

function recordFailure(
  severity: IncidentSeverity,
  subsystem: IncidentSubsystem,
  source: string,
  statusCode: number,
  message: string
) {
  const cleanMsg = String(message || 'Unexpected error').slice(0, 400);
  const existingOpen = runtimeIncidents.find(
    (item) => item.status !== 'resolved' && item.source === source && item.message === cleanMsg
  );
  if (existingOpen) {
    existingOpen.occurrences += 1;
    existingOpen.timestamp = new Date().toISOString();
    existingOpen.statusCode = statusCode || existingOpen.statusCode;
    return;
  }
  runtimeIncidents.unshift({
    id: cryptoSecureId('inc_', 4),
    timestamp: new Date().toISOString(),
    severity,
    subsystem,
    source: source.slice(0, 120),
    statusCode: statusCode || 500,
    message: cleanMsg,
    status: 'open',
    occurrences: 1,
  });
  if (runtimeIncidents.length > 150) {
    runtimeIncidents.length = 150;
  }
}

export function markQuotaExhausted(err?: any) {
  if (isQuotaError(err)) {
    quotaCooldownUntil = Date.now() + 4 * 1000;
    recordFailure('warning', 'AI', 'Gemini Quota Cooldown', 429, String(err?.message || 'Rate limit / quota reached'));
  }
}

interface ServerUserAccessRecord {
  userId: string;
  email?: string;
  displayName?: string;
  status: 'active' | 'revoked' | 'blocked';
  revokedAfterMs: number;
  reason?: string;
  updatedBy?: string;
  updatedAt: string;
}

const USER_ACCESS_FILE = migrateRootJsonToDataDir('.liddy_user_access.json', 'user_access.json');
const runtimeUserAccessMap = new Map<string, ServerUserAccessRecord>();

function loadUserAccessStore() {
  try {
    if (fs.existsSync(USER_ACCESS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(USER_ACCESS_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        parsed.forEach((rec: ServerUserAccessRecord) => {
          if (rec?.userId) runtimeUserAccessMap.set(rec.userId, rec);
        });
      }
    }
  } catch {}
}

function saveUserAccessStore() {
  try {
    ensureDataDir();
    fs.writeFileSync(USER_ACCESS_FILE, JSON.stringify(Array.from(runtimeUserAccessMap.values()), null, 2), { mode: 0o600 });
  } catch {}
}

loadUserAccessStore();

function findUserAccessRecord(uid?: string | null, email?: string | null): ServerUserAccessRecord | null {
  if (uid && runtimeUserAccessMap.has(uid)) {
    return runtimeUserAccessMap.get(uid) || null;
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanEmail) {
    for (const rec of runtimeUserAccessMap.values()) {
      if (rec.email && rec.email.toLowerCase() === cleanEmail) {
        return rec;
      }
    }
  }
  return null;
}

function extractJwtTimestamps(idToken: string): { iatMs?: number; authTimeMs?: number } {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return {};
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    return {
      iatMs: typeof json.iat === 'number' ? json.iat * 1000 : undefined,
      authTimeMs: typeof json.auth_time === 'number' ? json.auth_time * 1000 : undefined,
    };
  } catch {
    return {};
  }
}

interface VerifiedFirebaseUserResult {
  ok: boolean;
  uid?: string;
  email?: string;
  emailVerified?: boolean;
  authTimeMs?: number;
  iatMs?: number;
  status?: number;
  error?: string;
}

const verifiedTokenCache = new Map<string, { data: VerifiedFirebaseUserResult; expiresAt: number }>();

async function verifyFirebaseUserToken(req: express.Request): Promise<VerifiedFirebaseUserResult> {
  const authHeader = String(req.headers.authorization || '');
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    return { ok: false, status: 401, error: 'Missing Authorization Bearer token.' };
  }
  if (!FIREBASE_WEB_API_KEY) {
    return { ok: false, status: 503, error: 'Firebase identity configuration is missing on server.' };
  }
  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  try {
    const resp = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await resp.json().catch(() => ({}));
    const user = data?.users?.[0];
    if (!resp.ok || !user?.localId) {
      return { ok: false, status: 401, error: data?.error?.message || 'Invalid or expired session token.' };
    }
    const ts = extractJwtTimestamps(idToken);
    const result: VerifiedFirebaseUserResult = {
      ok: true,
      uid: String(user.localId),
      email: String(user.email || '').toLowerCase(),
      emailVerified: Boolean(user.emailVerified),
      authTimeMs: ts.authTimeMs,
      iatMs: ts.iatMs,
    };
    verifiedTokenCache.set(tokenHash, { data: result, expiresAt: Date.now() + 60_000 });
    if (verifiedTokenCache.size > 500) {
      const firstKey = verifiedTokenCache.keys().next().value;
      if (firstKey) verifiedTokenCache.delete(firstKey);
    }
    return result;
  } catch (err: any) {
    return { ok: false, status: 502, error: err?.message || 'Failed to verify authentication token.' };
  }
}

async function verifyAdminRequest(req: express.Request): Promise<{ ok: boolean; uid?: string; email?: string; status?: number; error?: string }> {
  const verified = await verifyFirebaseUserToken(req);
  if (!verified.ok || !verified.uid) {
    return { ok: false, status: verified.status || 401, error: verified.error || 'Missing admin Authorization Bearer token.' };
  }
  const email = verified.email || '';
  const accessRec = findUserAccessRecord(verified.uid, email);
  if (accessRec?.status === 'blocked' && email !== PLATFORM_OWNER_EMAIL) {
    return { ok: false, status: 403, error: 'Your account has been blocked by the platform administrator.' };
  }
  if (email === PLATFORM_OWNER_EMAIL && verified.emailVerified) {
    return { ok: true, uid: verified.uid, email };
  }
  return { ok: false, status: 403, error: `Access denied for ${email || verified.uid}. Owner verification required.` };
}

// Enforce verified blocked/revoked user access + track all /api/* requests + enforce Admin maintenance switches
app.use(async (req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();

  if (req.path !== '/api/access/status' && req.path !== '/api/health') {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ') && authHeader.length > 16) {
      const verified = await verifyFirebaseUserToken(req);
      if (verified.ok && verified.uid && verified.email !== PLATFORM_OWNER_EMAIL) {
        const accessRec = findUserAccessRecord(verified.uid, verified.email);
        if (accessRec?.status === 'blocked') {
          return res.status(403).json({
            error: 'Your account has been blocked from using Liddy by an administrator.',
            code: 'ACCOUNT_BLOCKED',
          });
        }
        if (accessRec?.status === 'revoked') {
          const tokenIssuedMs = verified.authTimeMs || verified.iatMs || 0;
          if (!tokenIssuedMs || tokenIssuedMs < accessRec.revokedAfterMs) {
            return res.status(401).json({
              error: 'Your session was revoked by an administrator. Please sign in again.',
              code: 'SESSION_REVOKED',
            });
          }
        }
      }
    }
  }

  const started = Date.now();
  const normPath = req.path
    .replace(/\/org-[^/]+$/, '/:orgId')
    .replace(/\/imgjob_[a-zA-Z0-9_-]+(\/fallback)?$/, '/:jobId$1');
  const key = `${req.method} ${normPath}`;

  if (
    (normPath.startsWith('/api/gemini/vision-') ||
      normPath === '/api/gemini/generate-image' ||
      normPath.startsWith('/api/gemini/image-jobs') ||
      normPath === '/api/gemini/enhance-prompt') &&
    !serviceControls.aiVision
  ) {
    return res.status(503).json({
      error: serviceControls.maintenanceBanner || 'Vision AI studio is currently paused by the platform administrator.',
    });
  }
  if (
    (normPath === '/api/gemini/agent' ||
      normPath === '/api/gemini/receipt' ||
      normPath === '/api/gemini/automation' ||
      normPath === '/api/gemini/tts' ||
      normPath === '/api/gemini/voice-memo' ||
      normPath === '/api/gemini/generate-invoice' ||
      normPath === '/api/gemini/perfect-invoice') &&
    !serviceControls.aiAssistant
  ) {
    return res.status(503).json({
      error: serviceControls.maintenanceBanner || 'AI Assistant services are currently paused by the administrator.',
    });
  }
  if (
    normPath.startsWith('/api/payments/') &&
    !normPath.startsWith('/api/payments/payout-config') &&
    normPath !== '/api/payments/history' &&
    !serviceControls.paymentsGateway
  ) {
    return res.status(503).json({
      error: serviceControls.maintenanceBanner || 'Payments checkout gateway is temporarily paused for maintenance.',
    });
  }
  if (
    (normPath.startsWith('/api/markets/') || normPath === '/api/gemini/market-news' || normPath.startsWith('/api/gemini/search-')) &&
    !serviceControls.marketStream
  ) {
    return res.status(503).json({
      error: serviceControls.maintenanceBanner || 'Live market data services are temporarily paused by the administrator.',
    });
  }

  res.on('finish', () => {
    const latency = Date.now() - started;
    const existing = apiMetricsMap.get(key) || {
      routeKey: key,
      method: req.method,
      path: normPath,
      subsystem: classifySubsystem(normPath),
      totalCalls: 0,
      successCount: 0,
      errorCount: 0,
      totalLatencyMs: 0,
      lastLatencyMs: 0,
      lastStatus: null,
      lastCalledAt: null,
      lastError: null,
    };
    existing.totalCalls += 1;
    existing.totalLatencyMs += latency;
    existing.lastLatencyMs = latency;
    existing.lastStatus = res.statusCode;
    existing.lastCalledAt = new Date().toISOString();
    if (res.statusCode >= 400) {
      existing.errorCount += 1;
      existing.lastError = `HTTP ${res.statusCode}`;
      if (res.statusCode >= 500) {
        recordFailure('error', classifySubsystem(normPath) as IncidentSubsystem, key, res.statusCode, `Endpoint returned HTTP ${res.statusCode}`);
      }
    } else {
      existing.successCount += 1;
    }
    apiMetricsMap.set(key, existing);
  });

  next();
});

// ==========================================
// REAL-TIME MARKET AGGREGATOR & STREAM ENGINE
// ==========================================
interface LiveIndexItem {
  name: string;
  symbol: string;
  value: string;
  rawPrice: number;
  change: string;
  isPositive: boolean;
  currency?: string;
}

interface LiveCompanyItem {
  ticker: string;
  yahooSymbol: string;
  name: string;
  exchange: 'NYSE / NASDAQ' | 'NSE / BSE' | 'LSE / Euronext' | 'TSE / HKEX';
  sector: string;
  marketCap: string;
  sharesOutstanding?: number;
  price: string;
  rawPrice: number;
  change: string;
  isPositive: boolean;
  volume: string;
  peRatio?: string;
  week52High?: string;
  week52Low?: string;
  headquarters?: string;
  ceo?: string;
  description?: string;
  investorUrl?: string;
  dividendYield?: string;
  currencyCode?: string;
  country?: string;
}

interface LiveNewsItem {
  title: string;
  source: string;
  summary: string;
  category: string;
  timeAgo: string;
  url: string;
  publishedAt?: string;
  impact?: 'HIGH' | 'MEDIUM' | 'MACRO';
  sentiment?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

interface ExchangeClockStatus {
  region: string;
  isOpen: boolean;
  time: string;
  localTime: string;
}

function isExchangeOpenInTz(timeZone: string, openHour: number, openMin: number, closeHour: number, closeMin: number): { isOpen: boolean; localTime: string } {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const weekday = parts.find(p => p.type === 'weekday')?.value || '';
    const hour = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
    const minute = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);

    const isWeekday = !['Sat', 'Sun'].includes(weekday);
    const mins = hour * 60 + minute;
    const startMins = openHour * 60 + openMin;
    const endMins = closeHour * 60 + closeMin;

    return {
      isOpen: isWeekday && mins >= startMins && mins < endMins,
      localTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
  } catch {
    return { isOpen: false, localTime: '--:--' };
  }
}

function computeLiveMarketStatus(): ExchangeClockStatus[] {
  const nyse = isExchangeOpenInTz('America/New_York', 9, 30, 16, 0);
  const nse = isExchangeOpenInTz('Asia/Kolkata', 9, 15, 15, 30);
  const lse = isExchangeOpenInTz('Europe/London', 8, 0, 16, 30);
  const tse = isExchangeOpenInTz('Asia/Tokyo', 9, 0, 15, 0);

  return [
    { region: 'US (NYSE / NASDAQ)', isOpen: nyse.isOpen, time: '09:30 - 16:00 ET', localTime: nyse.localTime },
    { region: 'India (NSE / BSE)', isOpen: nse.isOpen, time: '09:15 - 15:30 IST', localTime: nse.localTime },
    { region: 'Europe (LSE / Euronext)', isOpen: lse.isOpen, time: '08:00 - 16:30 UK', localTime: lse.localTime },
    { region: 'Asia (Tokyo / HKEX)', isOpen: tse.isOpen, time: '09:00 - 15:00 JST', localTime: tse.localTime },
  ];
}

function formatNumber(n: number, decimals = 2): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatPriceByCurrency(price: number, currency?: string, exchange?: string): string {
  const c = (currency || '').toUpperCase();
  if (c === 'INR' || exchange === 'NSE / BSE') {
    return `${formatNumber(price, 2)} ₹`;
  }
  if (c === 'EUR') {
    return `€${formatNumber(price, 2)}`;
  }
  if (c === 'GBP') {
    return `£${formatNumber(price, 2)}`;
  }
  if (c === 'JPY') {
    return `¥${formatNumber(price, 0)}`;
  }
  if (c === 'HKD') {
    return `HK$${formatNumber(price, 2)}`;
  }
  if (c === 'TWD') {
    return `NT$${formatNumber(price, 1)}`;
  }
  return `$${formatNumber(price, 2)}`;
}

function formatVolume(vol?: number): string {
  if (!vol || !isFinite(vol) || vol <= 0) return '—';
  if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return String(Math.round(vol));
}

function formatMarketCap(price: number, shares?: number, currency?: string, exchange?: string, fallback?: string): string {
  if (!shares || !price || !isFinite(price)) return fallback || '—';
  const rawCap = price * shares;
  const c = (currency || '').toUpperCase();
  if (c === 'INR' || exchange === 'NSE / BSE') {
    const lakhCr = rawCap / 1e12;
    if (lakhCr >= 1) return `₹${lakhCr.toFixed(2)} Lakh Cr`;
    const cr = rawCap / 1e7;
    return `₹${Math.round(cr).toLocaleString('en-IN')} Cr`;
  }
  const sym = c === 'EUR' ? '€' : c === 'JPY' ? '¥' : c === 'HKD' ? 'HK$' : c === 'GBP' ? '£' : '$';
  if (rawCap >= 1e12) return `${sym}${(rawCap / 1e12).toFixed(2)}T`;
  if (rawCap >= 1e9) return `${sym}${(rawCap / 1e9).toFixed(1)}B`;
  if (rawCap >= 1e6) return `${sym}${(rawCap / 1e6).toFixed(0)}M`;
  return fallback || '—';
}

function computeRelativeTimeAgo(dateInput?: string | number): string {
  if (!dateInput) return 'Just now';
  const ms = typeof dateInput === 'number'
    ? (dateInput < 1e12 ? dateInput * 1000 : dateInput)
    : Date.parse(dateInput);
  if (!ms || isNaN(ms)) return 'Recent';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function stripCdataBlocks(input: string): string {
  let out = input;
  let searchFrom = 0;
  while (searchFrom < out.length) {
    const start = out.indexOf('<![CDATA[', searchFrom);
    if (start === -1) break;
    const end = out.indexOf(']]>', start + 9);
    if (end === -1) break;
    const inner = out.slice(start + 9, end);
    out = `${out.slice(0, start)}${inner}${out.slice(end + 3)}`;
    searchFrom = start + inner.length;
  }
  return out;
}

const HTML_ENTITY_DECODE_MAP: Record<string, string> = {
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  apos: "'",
  nbsp: ' ',
  amp: '&',
};

function decodeHtmlEntities(str: string): string {
  let out = String(str || '').slice(0, 8000);
  // Multi-pass CDATA & HTML tag removal using bounded/linear scans so nested fragments cannot survive
  for (let pass = 0; pass < 4; pass++) {
    const next = stripCdataBlocks(out).replace(/<[^>]{0,2000}>/g, '');
    if (next === out) break;
    out = next;
  }
  return out
    .replace(/[<>]/g, '')
    .replace(/&(lt|gt|quot|#39|apos|nbsp|amp);/gi, (full, ent: string) => {
      return HTML_ENTITY_DECODE_MAP[ent.toLowerCase()] ?? full;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function inferNewsMetadata(title: string, summary: string): {
  category: string;
  impact: 'HIGH' | 'MEDIUM' | 'MACRO';
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
} {
  const txt = `${title} ${summary}`.toLowerCase();
  let category = 'Equities';
  if (txt.includes('fed') || txt.includes('inflation') || txt.includes('rate') || txt.includes('treasury') || txt.includes('gdp') || txt.includes('cpi') || txt.includes('central bank')) {
    category = 'Macroeconomics';
  } else if (txt.includes('india') || txt.includes('nifty') || txt.includes('sensex') || txt.includes('rbi') || txt.includes('reliance') || txt.includes('tcs') || txt.includes('infosys')) {
    category = 'India Equities';
  } else if (txt.includes('nvidia') || txt.includes('apple') || txt.includes('microsoft') || txt.includes('chip') || txt.includes('semiconductor') || txt.includes('ai ') || txt.includes('tech')) {
    category = 'Technology';
  } else if (txt.includes('bitcoin') || txt.includes('crypto') || txt.includes('ethereum')) {
    category = 'Digital Assets';
  } else if (txt.includes('bond') || txt.includes('yield')) {
    category = 'Fixed Income';
  }

  let sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  if (/surge|rally|soar|record|gain|beat|jump|rise|upgrade|growth|boom|bull/.test(txt)) {
    sentiment = 'BULLISH';
  } else if (/drop|fall|plunge|miss|cut|slump|decline|warning|selloff|crash|bear/.test(txt)) {
    sentiment = 'BEARISH';
  }

  const impact: 'HIGH' | 'MEDIUM' | 'MACRO' =
    category === 'Macroeconomics' ? 'MACRO' : /billion|trillion|record|earnings|fed|surge|plunge/.test(txt) ? 'HIGH' : 'MEDIUM';

  return { category, impact, sentiment };
}

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface YahooQuoteResult {
  symbol: string;
  price: number;
  prevClose: number;
  changePct: number;
  volume?: number;
  week52High?: number;
  week52Low?: number;
  currency?: string;
  exchangeName?: string;
  shortName?: string;
  longName?: string;
}

function parseFormattedNumber(val: any): number | undefined {
  if (typeof val === 'number') return isFinite(val) ? val : undefined;
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/[,%\s+$€£¥₹]/g, '');
  if (!cleaned || cleaned.toUpperCase() === 'UNCH') return 0;
  const parsed = Number(cleaned);
  return isFinite(parsed) ? parsed : undefined;
}

async function fetchCnbcBatchQuotes(cnbcSymbols: string[]): Promise<Map<string, YahooQuoteResult>> {
  const resultMap = new Map<string, YahooQuoteResult>();
  if (cnbcSymbols.length === 0) return resultMap;
  try {
    const url = `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(cnbcSymbols.join('|'))}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return resultMap;
    const json: any = await resp.json();
    const quotes: any[] = json?.FormattedQuoteResult?.FormattedQuote || [];
    for (const q of quotes) {
      if (!q?.symbol || q.code !== 0) continue;
      let price = parseFormattedNumber(q.last);
      if (!price || price <= 0) continue;
      const rawCurrency = q.currencyCode;
      const isPence = rawCurrency === 'GBp' || rawCurrency === 'GBX';
      let week52High = parseFormattedNumber(q.yrhiprice);
      let week52Low = parseFormattedNumber(q.yrloprice);
      if (isPence) {
        price = price / 100;
        if (typeof week52High === 'number') week52High = week52High / 100;
        if (typeof week52Low === 'number') week52Low = week52Low / 100;
      }
      const changePct = typeof q.change_pct === 'string' && q.change_pct.toUpperCase() === 'UNCH'
        ? 0
        : (parseFormattedNumber(q.change_pct) ?? 0);
      const vol = parseFormattedNumber(q.volume);
      resultMap.set(q.symbol, {
        symbol: q.symbol,
        price,
        prevClose: changePct !== -100 ? price / (1 + changePct / 100) : price,
        changePct,
        volume: vol && vol > 0 ? vol : undefined,
        week52High: week52High && week52High > 0 ? week52High : undefined,
        week52Low: week52Low && week52Low > 0 ? week52Low : undefined,
        currency: isPence ? 'GBP' : rawCurrency,
        exchangeName: q.exchange,
        shortName: q.shortName,
        longName: q.name,
      });
    }
  } catch {
    // Fallback to Yahoo query2 per-symbol if CNBC temporarily unavailable
  }
  return resultMap;
}

async function fetchYahooChartQuote(yahooSymbol: string): Promise<YahooQuoteResult | null> {
  try {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1m&range=1d`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return null;
    const json: any = await resp.json();
    const result = json?.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta || typeof meta.regularMarketPrice !== 'number') return null;

    let price = meta.regularMarketPrice;
    const rawCurrency = meta.currency;
    // Yahoo returns LSE UK stocks like AZN.L in GBp (pence). Convert GBp -> GBP cleanly.
    const isPence = rawCurrency === 'GBp' || rawCurrency === 'GBX';
    let prevClose = typeof meta.chartPreviousClose === 'number'
      ? meta.chartPreviousClose
      : (typeof meta.previousClose === 'number' ? meta.previousClose : price);
    let week52High = meta.fiftyTwoWeekHigh;
    let week52Low = meta.fiftyTwoWeekLow;

    if (isPence) {
      price = price / 100;
      prevClose = prevClose / 100;
      if (typeof week52High === 'number') week52High = week52High / 100;
      if (typeof week52Low === 'number') week52Low = week52Low / 100;
    }

    const changePct = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;

    return {
      symbol: yahooSymbol,
      price,
      prevClose,
      changePct,
      volume: typeof meta.regularMarketVolume === 'number' ? meta.regularMarketVolume : undefined,
      week52High: typeof week52High === 'number' ? week52High : undefined,
      week52Low: typeof week52Low === 'number' ? week52Low : undefined,
      currency: isPence ? 'GBP' : rawCurrency,
      exchangeName: meta.fullExchangeName || meta.exchangeName,
      shortName: meta.shortName,
      longName: meta.longName,
    };
  } catch {
    return null;
  }
}

async function fetchCryptoQuotes(): Promise<{ btc?: { price: number; changePct: number }; eth?: { price: number; changePct: number } }> {
  // Primary: Binance 24hr Ticker API (real-time 24/7)
  try {
    const resp = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22%5D', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (resp.ok) {
      const arr: any[] = await resp.json();
      if (Array.isArray(arr) && arr.length > 0) {
        const btcRow = arr.find(r => r.symbol === 'BTCUSDT');
        const ethRow = arr.find(r => r.symbol === 'ETHUSDT');
        return {
          btc: btcRow ? { price: parseFloat(btcRow.lastPrice), changePct: parseFloat(btcRow.priceChangePercent) } : undefined,
          eth: ethRow ? { price: parseFloat(ethRow.lastPrice), changePct: parseFloat(ethRow.priceChangePercent) } : undefined,
        };
      }
    }
  } catch {
    // Fallback to CoinGecko
  }

  try {
    const resp = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (resp.ok) {
      const data: any = await resp.json();
      return {
        btc: data?.bitcoin ? { price: Number(data.bitcoin.usd), changePct: Number(data.bitcoin.usd_24h_change) } : undefined,
        eth: data?.ethereum ? { price: Number(data.ethereum.usd), changePct: Number(data.ethereum.usd_24h_change) } : undefined,
      };
    }
  } catch {
    // Both unavailable
  }

  return {};
}

// Tracked benchmark indices (CNBC primary batch symbol + Yahoo fallback)
const INDEX_DEFINITIONS = [
  { name: 'S&P 500', symbol: '^GSPC', cnbcSymbol: '.SPX', fallbackPrice: 5864.67 },
  { name: 'NASDAQ 100', symbol: '^NDX', cnbcSymbol: '.NDX', fallbackPrice: 20324.18 },
  { name: 'NIFTY 50', symbol: '^NSEI', cnbcSymbol: '.NSEI', fallbackPrice: 24854.05 },
  { name: 'BSE SENSEX', symbol: '^BSESN', cnbcSymbol: '', fallbackPrice: 81224.75 },
  { name: 'FTSE 100', symbol: '^FTSE', cnbcSymbol: '.FTSE', fallbackPrice: 8358.25 },
  { name: 'NIKKEI 225', symbol: '^N225', cnbcSymbol: '.N225', fallbackPrice: 38981.75 },
];

const CNBC_COMPANY_SYMBOL_MAP: Record<string, string> = {
  SPY: 'SPY',
  QQQ: 'QQQ',
  AAPL: 'AAPL',
  MSFT: 'MSFT',
  NVDA: 'NVDA',
  GOOGL: 'GOOGL',
  AMZN: 'AMZN',
  META: 'META',
  TSLA: 'TSLA',
  RELIANCE: 'RELIANCE-IN',
  TCS: 'TCS-IN',
  HDFCBANK: 'HDFCBANK-IN',
  INFY: 'INFY-IN',
  ZOMATO: 'ETERNAL-IN',
  AZN: 'AZN.L',
  ASML: 'ASML-NL',
  MC: 'MC-FR',
  '7203': '7203.T',
  '0700': '0700.HK',
  '2330': '2330-TW',
};

// Global listed equity fundamentals + live Yahoo Finance symbol mapping
const BASE_COMPANIES: Array<Omit<LiveCompanyItem, 'price' | 'rawPrice' | 'change' | 'isPositive' | 'volume'> & { fallbackPrice: number }> = [
  {
    ticker: 'SPY',
    yahooSymbol: 'SPY',
    name: 'SPDR S&P 500 ETF Trust',
    exchange: 'NYSE / NASDAQ',
    sector: 'Broad Market S&P 500 Index ETF',
    marketCap: '$595B',
    sharesOutstanding: 9.18e8,
    fallbackPrice: 584.20,
    peRatio: '27.8x',
    headquarters: 'Boston, MA, USA',
    ceo: 'Yie-Hsin Hung',
    description: 'The world’s largest and most actively traded ETF, tracking the benchmark S&P 500 large-cap US equities index.',
    investorUrl: 'https://www.ssga.com/us/en/intermediary/etfs/spdr-sp-500-etf-trust-spy',
    dividendYield: '1.22%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'QQQ',
    yahooSymbol: 'QQQ',
    name: 'Invesco QQQ Trust (Nasdaq-100)',
    exchange: 'NYSE / NASDAQ',
    sector: 'Technology & Large-Cap Innovation ETF',
    marketCap: '$292B',
    sharesOutstanding: 6.08e8,
    fallbackPrice: 495.60,
    peRatio: '31.4x',
    headquarters: 'Downers Grove, IL, USA',
    ceo: 'Andrew Schlossberg',
    description: 'Tracks the Nasdaq-100 Index, providing concentrated exposure to global technology and innovation leaders.',
    investorUrl: 'https://www.invesco.com/qqq-etf/',
    dividendYield: '0.58%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'AAPL',
    yahooSymbol: 'AAPL',
    name: 'Apple Inc.',
    exchange: 'NYSE / NASDAQ',
    sector: 'Consumer Hardware & Services',
    marketCap: '$3.54T',
    sharesOutstanding: 1.50e10,
    fallbackPrice: 232.50,
    peRatio: '34.8x',
    headquarters: 'Cupertino, CA, USA',
    ceo: 'Tim Cook',
    description: 'Designs, manufactures and markets iPhone, Mac, iPad, wearables, Apple Silicon and recurring cloud/media services.',
    investorUrl: 'https://investor.apple.com',
    dividendYield: '0.43%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'MSFT',
    yahooSymbol: 'MSFT',
    name: 'Microsoft Corporation',
    exchange: 'NYSE / NASDAQ',
    sector: 'Enterprise Cloud & Platforms',
    marketCap: '$3.24T',
    sharesOutstanding: 7.43e9,
    fallbackPrice: 435.20,
    peRatio: '36.2x',
    headquarters: 'Redmond, WA, USA',
    ceo: 'Satya Nadella',
    description: 'Global enterprise software and Azure hyperscale cloud computing leader powering workplace productivity and developer ecosystems.',
    investorUrl: 'https://www.microsoft.com/en-us/investor',
    dividendYield: '0.71%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'NVDA',
    yahooSymbol: 'NVDA',
    name: 'NVIDIA Corporation',
    exchange: 'NYSE / NASDAQ',
    sector: 'Semiconductors & Accelerated Compute',
    marketCap: '$3.35T',
    sharesOutstanding: 2.45e10,
    fallbackPrice: 138.40,
    peRatio: '58.4x',
    headquarters: 'Santa Clara, CA, USA',
    ceo: 'Jensen Huang',
    description: 'Pioneers GPU-accelerated computing, datacenter AI clusters, CUDA software platform and high-speed networking fabrics.',
    investorUrl: 'https://investor.nvidia.com',
    dividendYield: '0.03%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'GOOGL',
    yahooSymbol: 'GOOGL',
    name: 'Alphabet Inc.',
    exchange: 'NYSE / NASDAQ',
    sector: 'Global Search, Cloud & Systems',
    marketCap: '$2.18T',
    sharesOutstanding: 1.22e10,
    fallbackPrice: 178.60,
    peRatio: '24.3x',
    headquarters: 'Mountain View, CA, USA',
    ceo: 'Sundar Pichai',
    description: 'Operates Google Search, YouTube, Android, Google Cloud Platform and frontier computing research.',
    investorUrl: 'https://abc.xyz/investor',
    dividendYield: '0.45%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'AMZN',
    yahooSymbol: 'AMZN',
    name: 'Amazon.com Inc.',
    exchange: 'NYSE / NASDAQ',
    sector: 'Hyperscale Cloud & Commerce',
    marketCap: '$1.98T',
    sharesOutstanding: 1.05e10,
    fallbackPrice: 192.40,
    peRatio: '43.8x',
    headquarters: 'Seattle, WA, USA',
    ceo: 'Andy Jassy',
    description: 'Operates Amazon Web Services (AWS) cloud infrastructure, global e-commerce logistics and digital advertising.',
    investorUrl: 'https://ir.aboutamazon.com',
    dividendYield: '0.00%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'META',
    yahooSymbol: 'META',
    name: 'Meta Platforms Inc.',
    exchange: 'NYSE / NASDAQ',
    sector: 'Interactive Media & Open Models',
    marketCap: '$1.48T',
    sharesOutstanding: 2.52e9,
    fallbackPrice: 582.10,
    peRatio: '28.5x',
    headquarters: 'Menlo Park, CA, USA',
    ceo: 'Mark Zuckerberg',
    description: 'Connects billions globally via Facebook, Instagram, WhatsApp, Threads, open foundation models and Reality Labs.',
    investorUrl: 'https://investor.atmeta.com',
    dividendYield: '0.34%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'TSLA',
    yahooSymbol: 'TSLA',
    name: 'Tesla Inc.',
    exchange: 'NYSE / NASDAQ',
    sector: 'Electric Mobility & Energy Storage',
    marketCap: '$745B',
    sharesOutstanding: 3.21e9,
    fallbackPrice: 234.50,
    peRatio: '68.2x',
    headquarters: 'Austin, TX, USA',
    ceo: 'Elon Musk',
    description: 'Designs electric vehicles, utility-scale Megapack energy storage, solar systems and autonomous driving networks.',
    investorUrl: 'https://ir.tesla.com',
    dividendYield: '0.00%',
    currencyCode: 'USD',
    country: 'United States'
  },
  {
    ticker: 'RELIANCE',
    yahooSymbol: 'RELIANCE.NS',
    name: 'Reliance Industries Limited',
    exchange: 'NSE / BSE',
    sector: 'Energy Transition, Retail & 5G Telecom',
    marketCap: '₹18.10 Lakh Cr',
    sharesOutstanding: 1.353e10,
    fallbackPrice: 1339.70,
    peRatio: '26.4x',
    headquarters: 'Mumbai, Maharashtra, India',
    ceo: 'Mukesh Ambani',
    description: 'India’s largest private sector conglomerate spanning Jio 5G telecom, Reliance Retail, clean energy and refining.',
    investorUrl: 'https://www.ril.com/investors',
    dividendYield: '0.38%',
    currencyCode: 'INR',
    country: 'India'
  },
  {
    ticker: 'TCS',
    yahooSymbol: 'TCS.NS',
    name: 'Tata Consultancy Services',
    exchange: 'NSE / BSE',
    sector: 'Digital Transformation & Global IT',
    marketCap: '₹14.50 Lakh Cr',
    sharesOutstanding: 3.618e9,
    fallbackPrice: 4007.50,
    peRatio: '30.2x',
    headquarters: 'Mumbai, Maharashtra, India',
    ceo: 'K. Krithivasan',
    description: 'Global IT services and enterprise consulting leader operating across 55 countries for banking, retail and telecom clients.',
    investorUrl: 'https://www.tcs.com/investor-relations',
    dividendYield: '1.35%',
    currencyCode: 'INR',
    country: 'India'
  },
  {
    ticker: 'HDFCBANK',
    yahooSymbol: 'HDFCBANK.NS',
    name: 'HDFC Bank Limited',
    exchange: 'NSE / BSE',
    sector: 'Commercial, Retail & Digital Banking',
    marketCap: '₹13.10 Lakh Cr',
    sharesOutstanding: 7.64e9,
    fallbackPrice: 1710.50,
    peRatio: '19.5x',
    headquarters: 'Mumbai, Maharashtra, India',
    ceo: 'Sashidhar Jagdishan',
    description: 'India’s largest private-sector bank delivering retail banking, corporate treasury and UPI payment infrastructure.',
    investorUrl: 'https://www.hdfcbank.com/personal/investor-relations',
    dividendYield: '1.14%',
    currencyCode: 'INR',
    country: 'India'
  },
  {
    ticker: 'INFY',
    yahooSymbol: 'INFY.NS',
    name: 'Infosys Limited',
    exchange: 'NSE / BSE',
    sector: 'Enterprise Software & Cloud Consulting',
    marketCap: '₹7.80 Lakh Cr',
    sharesOutstanding: 4.15e9,
    fallbackPrice: 1880.00,
    peRatio: '27.8x',
    headquarters: 'Bengaluru, Karnataka, India',
    ceo: 'Salil Parekh',
    description: 'Global software major delivering cloud migration, Topaz platforms and enterprise engineering transformations.',
    investorUrl: 'https://www.infosys.com/investors.html',
    dividendYield: '2.36%',
    currencyCode: 'INR',
    country: 'India'
  },
  {
    ticker: 'ZOMATO',
    yahooSymbol: 'ETERNAL.NS',
    name: 'Eternal Limited (formerly Zomato Ltd.)',
    exchange: 'NSE / BSE',
    sector: 'Consumer Internet & Quick Commerce',
    marketCap: '₹2.42 Lakh Cr',
    sharesOutstanding: 9.65e9,
    fallbackPrice: 250.80,
    peRatio: '84.2x',
    headquarters: 'Gurugram, Haryana, India',
    ceo: 'Deepinder Goyal',
    description: 'Holding group operating Zomato food delivery, Blinkit 10-minute quick commerce, Hyperpure B2B supply and District live events.',
    investorUrl: 'https://www.zomato.com/investor-relations',
    dividendYield: '0.00%',
    currencyCode: 'INR',
    country: 'India'
  },
  {
    ticker: 'AZN',
    yahooSymbol: 'AZN.L',
    name: 'AstraZeneca PLC',
    exchange: 'LSE / Euronext',
    sector: 'Biopharmaceuticals & Oncology',
    marketCap: '£215B',
    sharesOutstanding: 1.55e9,
    fallbackPrice: 139.52,
    peRatio: '29.1x',
    headquarters: 'Cambridge, United Kingdom',
    ceo: 'Pascal Soriot',
    description: 'Global science-led biopharmaceutical leader focusing on oncology, rare diseases and cardiovascular therapies.',
    investorUrl: 'https://www.astrazeneca.com/investor-relations.html',
    dividendYield: '2.05%',
    currencyCode: 'GBP',
    country: 'United Kingdom'
  },
  {
    ticker: 'ASML',
    yahooSymbol: 'ASML.AS',
    name: 'ASML Holding N.V.',
    exchange: 'LSE / Euronext',
    sector: 'EUV Lithography Equipment',
    marketCap: '€278B',
    sharesOutstanding: 3.94e8,
    fallbackPrice: 705.00,
    peRatio: '36.8x',
    headquarters: 'Veldhoven, Netherlands',
    ceo: 'Christophe Fouquet',
    description: 'Sole global supplier of extreme ultraviolet (EUV) lithography systems essential for advanced sub-5nm semiconductor nodes.',
    investorUrl: 'https://www.asml.com/en/investors',
    dividendYield: '0.91%',
    currencyCode: 'EUR',
    country: 'Netherlands'
  },
  {
    ticker: 'MC',
    yahooSymbol: 'MC.PA',
    name: 'LVMH Moët Hennessy Louis Vuitton',
    exchange: 'LSE / Euronext',
    sector: 'Global Luxury Goods & Fashion',
    marketCap: '€315B',
    sharesOutstanding: 5.00e8,
    fallbackPrice: 630.00,
    peRatio: '22.8x',
    headquarters: 'Paris, France',
    ceo: 'Bernard Arnault',
    description: 'World’s premier luxury conglomerate encompassing Louis Vuitton, Christian Dior, Tiffany & Co. and Sephora.',
    investorUrl: 'https://www.lvmh.com/investors/',
    dividendYield: '2.05%',
    currencyCode: 'EUR',
    country: 'France'
  },
  {
    ticker: '7203',
    yahooSymbol: '7203.T',
    name: 'Toyota Motor Corporation',
    exchange: 'TSE / HKEX',
    sector: 'Automotive, Hybrid & Electrification',
    marketCap: '¥44.8T',
    sharesOutstanding: 1.31e10,
    fallbackPrice: 3418,
    peRatio: '9.8x',
    headquarters: 'Toyota City, Aichi, Japan',
    ceo: 'Koji Sato',
    description: 'World’s largest automotive manufacturer leading hybrid-electric powertrains, solid-state batteries and mobility systems.',
    investorUrl: 'https://global.toyota/en/ir/',
    dividendYield: '2.45%',
    currencyCode: 'JPY',
    country: 'Japan'
  },
  {
    ticker: '0700',
    yahooSymbol: '0700.HK',
    name: 'Tencent Holdings Limited',
    exchange: 'TSE / HKEX',
    sector: 'Digital Ecosystem, Gaming & Cloud',
    marketCap: 'HK$3.82T',
    sharesOutstanding: 9.28e9,
    fallbackPrice: 412.00,
    peRatio: '18.6x',
    headquarters: 'Shenzhen, China',
    ceo: 'Pony Ma Huateng',
    description: 'Operates WeChat social and payment ecosystem, global interactive gaming studios and enterprise cloud infrastructure.',
    investorUrl: 'https://www.tencent.com/en-us/investors.html',
    dividendYield: '0.82%',
    currencyCode: 'HKD',
    country: 'Hong Kong'
  },
  {
    ticker: '2330',
    yahooSymbol: '2330.TW',
    name: 'Taiwan Semiconductor (TSMC)',
    exchange: 'TSE / HKEX',
    sector: 'Pure-Play Silicon Foundry',
    marketCap: 'NT$27.5T',
    sharesOutstanding: 2.59e10,
    fallbackPrice: 1060.0,
    peRatio: '26.1x',
    headquarters: 'Hsinchu, Taiwan',
    ceo: 'C.C. Wei',
    description: 'World’s largest dedicated independent semiconductor foundry manufacturing leading-edge 3nm and 2nm silicon.',
    investorUrl: 'https://investor.tsmc.com/english',
    dividendYield: '1.48%',
    currencyCode: 'TWD',
    country: 'Taiwan'
  }
];

// Dynamic runtime state for real-time market streaming
const dynamicWatchedCompanies = new Map<string, LiveCompanyItem & { yahooSymbol: string }>();
let liveMarketState: {
  indices: LiveIndexItem[];
  listedCompanies: LiveCompanyItem[];
  news: LiveNewsItem[];
  marketStatus: ExchangeClockStatus[];
  lastUpdated: string;
} = {
  indices: INDEX_DEFINITIONS.map((idx): LiveIndexItem => ({
    name: idx.name,
    symbol: idx.symbol,
    value: formatNumber(idx.fallbackPrice, 2),
    rawPrice: idx.fallbackPrice,
    change: '0.00%',
    isPositive: true,
  })).concat([
    { name: 'BITCOIN', symbol: 'BTC-USD', value: '$—', rawPrice: 0, change: '0.00%', isPositive: true, currency: 'USD' },
    { name: 'ETHEREUM', symbol: 'ETH-USD', value: '$—', rawPrice: 0, change: '0.00%', isPositive: true, currency: 'USD' },
  ]),
  listedCompanies: BASE_COMPANIES.map(c => ({
    ticker: c.ticker,
    yahooSymbol: c.yahooSymbol,
    name: c.name,
    exchange: c.exchange,
    sector: c.sector,
    marketCap: c.marketCap,
    sharesOutstanding: c.sharesOutstanding,
    price: formatPriceByCurrency(c.fallbackPrice, c.currencyCode, c.exchange),
    rawPrice: c.fallbackPrice,
    change: '0.00%',
    isPositive: true,
    volume: '—',
    peRatio: c.peRatio,
    headquarters: c.headquarters,
    ceo: c.ceo,
    description: c.description,
    investorUrl: c.investorUrl,
    dividendYield: c.dividendYield,
    currencyCode: c.currencyCode,
    country: c.country,
  })),
  news: [],
  marketStatus: computeLiveMarketStatus(),
  lastUpdated: new Date().toISOString(),
};

let lastQuotesFetchAt = 0;
let lastNewsFetchAt = 0;
let inFlightRefreshPromise: Promise<typeof liveMarketState> | null = null;

function extractXmlTagBlocks(xml: string, tagName: string, limit = 16): string[] {
  const blocks: string[] = [];
  const lower = xml.toLowerCase();
  const openToken = `<${tagName.toLowerCase()}`;
  const closeToken = `</${tagName.toLowerCase()}>`;
  let cursor = 0;
  while (cursor < xml.length && blocks.length < limit) {
    const openIdx = lower.indexOf(openToken, cursor);
    if (openIdx === -1) break;
    const afterOpenChar = lower.charAt(openIdx + openToken.length);
    if (afterOpenChar && afterOpenChar !== '>' && !/\s/.test(afterOpenChar)) {
      cursor = openIdx + openToken.length;
      continue;
    }
    const gtIdx = xml.indexOf('>', openIdx + openToken.length);
    if (gtIdx === -1) break;
    const closeIdx = lower.indexOf(closeToken, gtIdx + 1);
    if (closeIdx === -1) break;
    blocks.push(xml.slice(gtIdx + 1, closeIdx));
    cursor = closeIdx + closeToken.length;
  }
  return blocks;
}

async function fetchLiveRssNews(): Promise<LiveNewsItem[]> {
  const feeds = [
    { url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664', defaultSource: 'CNBC Markets' },
    { url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147', defaultSource: 'CNBC Business' },
    { url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,%5ENDX,%5ENSEI,AAPL,NVDA,MSFT,RELIANCE.NS,TCS.NS,BTC-USD&region=US&lang=en-US', defaultSource: 'Yahoo Finance Wire' },
  ];

  const aggregated: LiveNewsItem[] = [];
  const seenTitles = new Set<string>();

  await Promise.all(feeds.map(async (feed) => {
    try {
      const resp = await fetch(feed.url, {
        headers: { 'User-Agent': BROWSER_USER_AGENT },
        signal: AbortSignal.timeout(7000),
      });
      if (!resp.ok) return;
      const xml = (await resp.text()).slice(0, 500_000);
      const items = extractXmlTagBlocks(xml, 'item', 8);
      for (const itemXml of items) {
        const titleRaw = extractXmlTagBlocks(itemXml, 'title', 1)[0] || '';
        const linkRaw = extractXmlTagBlocks(itemXml, 'link', 1)[0] || '';
        const pubDateRaw = extractXmlTagBlocks(itemXml, 'pubDate', 1)[0] || '';
        const descRaw = extractXmlTagBlocks(itemXml, 'description', 1)[0] || '';
        const sourceRaw = extractXmlTagBlocks(itemXml, 'source', 1)[0] || '';

        const title = decodeHtmlEntities(titleRaw);
        const url = decodeHtmlEntities(linkRaw);
        const summary = decodeHtmlEntities(descRaw) || title;
        const source = decodeHtmlEntities(sourceRaw) || feed.defaultSource;

        if (!title || seenTitles.has(title.toLowerCase())) continue;
        seenTitles.add(title.toLowerCase());

        const meta = inferNewsMetadata(title, summary);
        aggregated.push({
          title,
          source,
          summary: summary.length > 260 ? `${summary.slice(0, 257)}...` : summary,
          category: meta.category,
          timeAgo: computeRelativeTimeAgo(decodeHtmlEntities(pubDateRaw)),
          url: url || 'https://www.cnbc.com/markets/',
          publishedAt: decodeHtmlEntities(pubDateRaw),
          impact: meta.impact,
          sentiment: meta.sentiment,
        });
      }
    } catch {
      // Ignore single feed failure
    }
  }));

  if (aggregated.length < 4) {
    const yahooGeneral = await fetchYahooNewsSearch('global stock market equities');
    for (const item of yahooGeneral) {
      if (!seenTitles.has(item.title.toLowerCase())) {
        seenTitles.add(item.title.toLowerCase());
        aggregated.push(item);
      }
    }
  }

  return aggregated.slice(0, 12);
}

async function fetchYahooNewsSearch(query: string): Promise<LiveNewsItem[]> {
  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=0&newsCount=8`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return [];
    const data: any = await resp.json();
    const newsArr: any[] = data?.news || [];
    return newsArr.map((n) => {
      const title = n.title || '';
      const meta = inferNewsMetadata(title, n.publisher || '');
      return {
        title,
        source: n.publisher || 'Financial Wire',
        summary: `${title}${n.relatedTickers?.length ? ` · Related: ${n.relatedTickers.slice(0, 4).join(', ')}` : ''}`,
        category: meta.category,
        timeAgo: computeRelativeTimeAgo(n.providerPublishTime),
        url: n.link || 'https://finance.yahoo.com/',
        publishedAt: n.providerPublishTime ? new Date(n.providerPublishTime * 1000).toISOString() : undefined,
        impact: meta.impact,
        sentiment: meta.sentiment,
      };
    }).filter(n => Boolean(n.title));
  } catch {
    return [];
  }
}

function mapYahooExchangeLabel(exchangeName?: string, symbol?: string): 'NYSE / NASDAQ' | 'NSE / BSE' | 'LSE / Euronext' | 'TSE / HKEX' {
  const sym = (symbol || '').toUpperCase();
  const ex = (exchangeName || '').toUpperCase();
  if (sym.endsWith('.NS') || sym.endsWith('.BO') || ex.includes('NSE') || ex.includes('BSE') || ex.includes('BOMBAY') || ex.includes('INDIA')) {
    return 'NSE / BSE';
  }
  if (sym.endsWith('.L') || sym.endsWith('.PA') || sym.endsWith('.AS') || sym.endsWith('.DE') || ex.includes('LSE') || ex.includes('LON') || ex.includes('PAR') || ex.includes('EURONEXT') || ex.includes('AMS') || ex.includes('XETRA')) {
    return 'LSE / Euronext';
  }
  if (sym.endsWith('.T') || sym.endsWith('.HK') || sym.endsWith('.TW') || ex.includes('TOKYO') || ex.includes('HKSE') || ex.includes('TAIWAN') || ex.includes('JPX')) {
    return 'TSE / HKEX';
  }
  return 'NYSE / NASDAQ';
}

async function resolveAndSubscribeTicker(rawQuery: string): Promise<LiveCompanyItem | null> {
  const clean = rawQuery.trim().toUpperCase();
  if (!clean) return null;

  // 1. Check already tracked BASE_COMPANIES or dynamicWatchedCompanies
  const existing = liveMarketState.listedCompanies.find(
    c => c.ticker.toUpperCase() === clean || c.yahooSymbol.toUpperCase() === clean || c.name.toUpperCase().includes(clean)
  );
  if (existing) {
    const fresh = await fetchYahooChartQuote(existing.yahooSymbol);
    if (fresh) {
      const updated: LiveCompanyItem = {
        ...existing,
        price: formatPriceByCurrency(fresh.price, fresh.currency || existing.currencyCode, existing.exchange),
        rawPrice: fresh.price,
        change: `${fresh.changePct >= 0 ? '+' : ''}${fresh.changePct.toFixed(2)}%`,
        isPositive: fresh.changePct >= 0,
        volume: formatVolume(fresh.volume) !== '—' ? formatVolume(fresh.volume) : existing.volume,
        week52High: fresh.week52High ? formatPriceByCurrency(fresh.week52High, fresh.currency, existing.exchange) : existing.week52High,
        week52Low: fresh.week52Low ? formatPriceByCurrency(fresh.week52Low, fresh.currency, existing.exchange) : existing.week52Low,
        marketCap: formatMarketCap(fresh.price, existing.sharesOutstanding, fresh.currency || existing.currencyCode, existing.exchange, existing.marketCap),
      };
      // Update in liveMarketState immediately
      liveMarketState.listedCompanies = liveMarketState.listedCompanies.map(c =>
        c.ticker === updated.ticker ? updated : c
      );
      return updated;
    }
    return existing;
  }

  // 2. Query Yahoo Finance Search API to resolve exact ticker symbol across global exchanges
  try {
    const searchUrl = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(rawQuery.trim())}&quotesCount=6&newsCount=0`;
    const searchResp = await fetch(searchUrl, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (searchResp.ok) {
      const searchJson: any = await searchResp.json();
      const quotes: any[] = (searchJson?.quotes || []).filter((q: any) =>
        q.symbol && ['EQUITY', 'ETF', 'INDEX', 'CRYPTOCURRENCY'].includes(q.quoteType || 'EQUITY')
      );
      const best = quotes[0];
      if (best?.symbol) {
        const yahooSymbol = String(best.symbol);
        const displayTicker = yahooSymbol.replace(/\.(NS|BO|L|PA|AS|DE|T|HK|TW)$/i, '').toUpperCase();
        const chartQuote = await fetchYahooChartQuote(yahooSymbol);
        if (chartQuote) {
          const exchange = mapYahooExchangeLabel(chartQuote.exchangeName || best.exchDisp, yahooSymbol);
          const resolved: LiveCompanyItem = {
            ticker: displayTicker,
            yahooSymbol,
            name: chartQuote.longName || best.longname || chartQuote.shortName || best.shortname || displayTicker,
            exchange,
            sector: best.sectorDisp || best.industryDisp || best.quoteType || 'Global Equities',
            marketCap: '—',
            price: formatPriceByCurrency(chartQuote.price, chartQuote.currency, exchange),
            rawPrice: chartQuote.price,
            change: `${chartQuote.changePct >= 0 ? '+' : ''}${chartQuote.changePct.toFixed(2)}%`,
            isPositive: chartQuote.changePct >= 0,
            volume: formatVolume(chartQuote.volume),
            peRatio: '—',
            week52High: chartQuote.week52High ? formatPriceByCurrency(chartQuote.week52High, chartQuote.currency, exchange) : '—',
            week52Low: chartQuote.week52Low ? formatPriceByCurrency(chartQuote.week52Low, chartQuote.currency, exchange) : '—',
            description: `${chartQuote.longName || best.shortname || displayTicker} traded live on ${chartQuote.exchangeName || exchange}.`,
            investorUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(yahooSymbol)}`,
            currencyCode: chartQuote.currency,
          };

          dynamicWatchedCompanies.set(resolved.ticker, resolved);
          if (!liveMarketState.listedCompanies.some(c => c.ticker === resolved.ticker)) {
            liveMarketState.listedCompanies = [resolved, ...liveMarketState.listedCompanies];
          }
          return resolved;
        }
      }
    }
  } catch {
    // Fall through to Gemini search fallback if needed
  }

  return null;
}

async function refreshLiveMarketState(force = false): Promise<typeof liveMarketState> {
  const now = Date.now();
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }
  if (!force && lastQuotesFetchAt > 0 && now - lastQuotesFetchAt < 3500) {
    liveMarketState.marketStatus = computeLiveMarketStatus();
    return liveMarketState;
  }

  inFlightRefreshPromise = (async () => {
    try {
      const allCompanies = [...liveMarketState.listedCompanies];

      // 1. Collect all CNBC-mapped symbols (indices + base equities) for ONE single real-time batch request
      const cnbcSymbols: string[] = [];
      for (const idx of INDEX_DEFINITIONS) {
        if (idx.cnbcSymbol) cnbcSymbols.push(idx.cnbcSymbol);
      }
      for (const comp of allCompanies) {
        const cnbcSym = CNBC_COMPANY_SYMBOL_MAP[comp.ticker];
        if (cnbcSym) cnbcSymbols.push(cnbcSym);
      }

      // Dynamic user-searched companies (not in BASE_COMPANIES) + BSE SENSEX use targeted query2 Yahoo chart calls
      const yahooOnlyCompanies = allCompanies.filter(c => !CNBC_COMPANY_SYMBOL_MAP[c.ticker]);

      const [cnbcMap, sensexQuote, cryptoResults, ...dynamicYahooQuotes] = await Promise.all([
        fetchCnbcBatchQuotes(cnbcSymbols),
        fetchYahooChartQuote('^BSESN'),
        fetchCryptoQuotes(),
        ...yahooOnlyCompanies.slice(0, 8).map(async (c) => ({
          ticker: c.ticker,
          quote: await fetchYahooChartQuote(c.yahooSymbol),
        })),
      ]);

      // Build updated indices
      const updatedIndices: LiveIndexItem[] = await Promise.all(
        INDEX_DEFINITIONS.map(async (def): Promise<LiveIndexItem> => {
          let quote: YahooQuoteResult | null | undefined = def.cnbcSymbol
            ? cnbcMap.get(def.cnbcSymbol)
            : (def.symbol === '^BSESN' ? sensexQuote : undefined);

          if (!quote && def.symbol !== '^BSESN') {
            quote = await fetchYahooChartQuote(def.symbol);
          }

          if (quote) {
            return {
              name: def.name,
              symbol: def.symbol,
              value: formatNumber(quote.price, 2),
              rawPrice: quote.price,
              change: `${quote.changePct >= 0 ? '+' : ''}${quote.changePct.toFixed(2)}%`,
              isPositive: quote.changePct >= 0,
              currency: quote.currency,
            };
          }

          const prev = liveMarketState.indices.find(i => i.name === def.name);
          return prev || {
            name: def.name,
            symbol: def.symbol,
            value: formatNumber(def.fallbackPrice, 2),
            rawPrice: def.fallbackPrice,
            change: '0.00%',
            isPositive: true,
          };
        })
      );

      const prevBtc = liveMarketState.indices.find(i => i.name === 'BITCOIN');
      const prevEth = liveMarketState.indices.find(i => i.name === 'ETHEREUM');

      updatedIndices.push(
        cryptoResults.btc
          ? {
              name: 'BITCOIN',
              symbol: 'BTC-USD',
              value: `$${formatNumber(cryptoResults.btc.price, 2)}`,
              rawPrice: cryptoResults.btc.price,
              change: `${cryptoResults.btc.changePct >= 0 ? '+' : ''}${cryptoResults.btc.changePct.toFixed(2)}%`,
              isPositive: cryptoResults.btc.changePct >= 0,
              currency: 'USD',
            }
          : (prevBtc || { name: 'BITCOIN', symbol: 'BTC-USD', value: '$—', rawPrice: 0, change: '0.00%', isPositive: true, currency: 'USD' }),
        cryptoResults.eth
          ? {
              name: 'ETHEREUM',
              symbol: 'ETH-USD',
              value: `$${formatNumber(cryptoResults.eth.price, 2)}`,
              rawPrice: cryptoResults.eth.price,
              change: `${cryptoResults.eth.changePct >= 0 ? '+' : ''}${cryptoResults.eth.changePct.toFixed(2)}%`,
              isPositive: cryptoResults.eth.changePct >= 0,
              currency: 'USD',
            }
          : (prevEth || { name: 'ETHEREUM', symbol: 'ETH-USD', value: '$—', rawPrice: 0, change: '0.00%', isPositive: true, currency: 'USD' })
      );

      // Map quotes onto companies
      const quoteMap = new Map<string, YahooQuoteResult>();
      for (const comp of allCompanies) {
        const cnbcSym = CNBC_COMPANY_SYMBOL_MAP[comp.ticker];
        if (cnbcSym && cnbcMap.has(cnbcSym)) {
          quoteMap.set(comp.ticker, cnbcMap.get(cnbcSym)!);
        }
      }
      for (const item of dynamicYahooQuotes) {
        if (item.quote) quoteMap.set(item.ticker, item.quote);
      }

      const updatedCompanies: LiveCompanyItem[] = allCompanies.map((comp) => {
        const q = quoteMap.get(comp.ticker);
        if (!q) return comp;
        const currency = q.currency || comp.currencyCode;
        return {
          ...comp,
          price: formatPriceByCurrency(q.price, currency, comp.exchange),
          rawPrice: q.price,
          change: `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%`,
          isPositive: q.changePct >= 0,
          volume: formatVolume(q.volume) !== '—' ? formatVolume(q.volume) : comp.volume,
          week52High: q.week52High ? formatPriceByCurrency(q.week52High, currency, comp.exchange) : comp.week52High,
          week52Low: q.week52Low ? formatPriceByCurrency(q.week52Low, currency, comp.exchange) : comp.week52Low,
          marketCap: formatMarketCap(q.price, comp.sharesOutstanding, currency, comp.exchange, comp.marketCap),
        };
      });

      // 3. Refresh RSS breaking news every 60 seconds or if empty
      let latestNews = liveMarketState.news;
      if (latestNews.length === 0 || Date.now() - lastNewsFetchAt > 60000) {
        const rss = await fetchLiveRssNews();
        if (rss.length > 0) {
          latestNews = rss;
          lastNewsFetchAt = Date.now();
        }
      } else {
        latestNews = latestNews.map(n => ({
          ...n,
          timeAgo: n.publishedAt ? computeRelativeTimeAgo(n.publishedAt) : n.timeAgo,
        }));
      }

      liveMarketState = {
        indices: updatedIndices,
        listedCompanies: updatedCompanies,
        news: latestNews,
        marketStatus: computeLiveMarketStatus(),
        lastUpdated: new Date().toISOString(),
      };
      lastQuotesFetchAt = Date.now();
      return liveMarketState;
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  return inFlightRefreshPromise;
}

// Live Market Snapshot REST endpoint
app.get('/api/markets/snapshot', async (req, res) => {
  try {
    const force = req.query.force === 'true' || lastQuotesFetchAt === 0 || Date.now() - lastQuotesFetchAt > 8000;
    const state = await refreshLiveMarketState(force);
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: sanitizePublicError(err, 'Failed to load live market snapshot') });
  }
});

// ==========================================
// SEO & CRAWLER ENDPOINTS (/robots.txt & /sitemap.xml)
// ==========================================
function resolvePublicOrigin(req: express.Request): string {
  const envUrl = process.env.APP_URL;
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

app.get('/robots.txt', (req, res) => {
  const origin = resolvePublicOrigin(req);
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nAllow: /workspace/\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`
  );
});

app.get('/sitemap.xml', (req, res) => {
  const origin = resolvePublicOrigin(req);
  const publicPaths = [
    { path: '/', priority: '1.0', changefreq: 'daily' },
    { path: '/workspace/overview', priority: '0.9', changefreq: 'daily' },
    { path: '/workspace/expenses', priority: '0.9', changefreq: 'daily' },
    { path: '/workspace/invoices', priority: '0.9', changefreq: 'weekly' },
    { path: '/workspace/markets', priority: '0.9', changefreq: 'always' },
    { path: '/workspace/agent', priority: '0.8', changefreq: 'weekly' },
    { path: '/workspace/vision', priority: '0.8', changefreq: 'weekly' },
    { path: '/workspace/pricing', priority: '0.9', changefreq: 'weekly' },
  ];
  const lastMod = new Date().toISOString().split('T')[0];
  const urlsXml = publicPaths
    .map(
      (item) =>
        `  <url>\n    <loc>${origin}${item.path}</loc>\n    <lastmod>${lastMod}</lastmod>\n    <changefreq>${item.changefreq}</changefreq>\n    <priority>${item.priority}</priority>\n  </url>`
    )
    .join('\n');

  res
    .type('application/xml')
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>`);
});

// ==========================================
// RUNTIME ANALYTICS & ORGANIZATION PORTAL API
// ==========================================
interface RuntimeAnalyticsEvent {
  id: string;
  eventType: string;
  featureWindow: string;
  userId: string;
  organizationId?: string;
  metadata?: string;
  revenueImpactUsd: number;
  createdAt: string;
}

interface RuntimeOrganization {
  orgId: string;
  name: string;
  industry: string;
  planTier: 'free' | 'pro' | 'team' | 'enterprise';
  seatCount: number;
  monthlyRevenueUsd: number;
  status: 'active' | 'trial' | 'paused' | 'churned';
  ownerUserId: string;
  billingEmail?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

const runtimeAnalyticsEvents: RuntimeAnalyticsEvent[] = [];
const runtimeOrganizations: RuntimeOrganization[] = [];

const VALID_ANALYTICS_TYPES = new Set([
  'feature_view',
  'invoice_created',
  'ocr_scan',
  'voice_session',
  'ad_impression',
  'affiliate_click',
  'pro_upgrade',
  'org_created',
  'vision_collab',
]);

app.post('/api/analytics/event', async (req, res) => {
  try {
    const { eventType, featureWindow, organizationId, metadata, revenueImpactUsd } = req.body || {};
    if (!eventType || !VALID_ANALYTICS_TYPES.has(String(eventType))) {
      return res.status(400).json({ error: 'Invalid eventType' });
    }
    const authHeader = String(req.headers.authorization || '');
    let resolvedUserId = 'guest';
    if (authHeader.startsWith('Bearer ')) {
      const authUser = await verifyFirebaseUserToken(req);
      if (authUser.ok && authUser.uid) {
        resolvedUserId = authUser.uid;
      }
    }
    const evt: RuntimeAnalyticsEvent = {
      id: cryptoSecureId('evt-', 5),
      eventType: String(eventType),
      featureWindow: String(featureWindow || 'home').slice(0, 64),
      userId: resolvedUserId.slice(0, 128),
      organizationId: organizationId ? String(organizationId).slice(0, 128) : undefined,
      metadata: metadata ? sanitizePublicError(String(metadata), '').slice(0, 300) : undefined,
      revenueImpactUsd: Math.max(0, Math.min(1_000_000, Number(revenueImpactUsd) || 0)),
      createdAt: new Date().toISOString(),
    };
    runtimeAnalyticsEvents.unshift(evt);
    if (runtimeAnalyticsEvents.length > 500) {
      runtimeAnalyticsEvents.length = 500;
    }
    res.status(201).json({ ok: true, event: evt });
  } catch (err: any) {
    res.status(500).json({ error: sanitizePublicError(err, 'Failed to record analytics event') });
  }
});

app.get('/api/analytics/summary', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const featureCounts: Record<string, number> = {};
  const eventCounts: Record<string, number> = {};
  let adImpressions = 0;
  let affiliateClicks = 0;
  let proUpgrades = 0;
  let voiceSessions = 0;
  let trackedAffiliateEstUsd = 0;
  const activeUsers = new Set<string>();

  for (const evt of runtimeAnalyticsEvents) {
    activeUsers.add(evt.userId);
    featureCounts[evt.featureWindow] = (featureCounts[evt.featureWindow] || 0) + 1;
    eventCounts[evt.eventType] = (eventCounts[evt.eventType] || 0) + 1;
    if (evt.eventType === 'ad_impression') adImpressions++;
    if (evt.eventType === 'affiliate_click') {
      affiliateClicks++;
      trackedAffiliateEstUsd += evt.revenueImpactUsd || 0;
    }
    if (evt.eventType === 'pro_upgrade') proUpgrades++;
    if (evt.eventType === 'voice_session') voiceSessions++;
  }

  const orgMrrUsd = runtimeOrganizations
    .filter((o) => o.status === 'active')
    .reduce((sum, o) => sum + (Number(o.monthlyRevenueUsd) || 0), 0);

  res.json({
    totalEvents: runtimeAnalyticsEvents.length,
    uniqueUsers: activeUsers.size,
    organizationCount: runtimeOrganizations.length,
    orgMrrUsd,
    adImpressions,
    affiliateClicks,
    trackedAffiliateEstUsd: Math.round(trackedAffiliateEstUsd * 100) / 100,
    proUpgrades,
    voiceSessions,
    featureCounts,
    eventCounts,
    recentEvents: runtimeAnalyticsEvents.slice(0, 40),
  });
});

app.get('/api/analytics/organizations', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  res.json({ organizations: runtimeOrganizations });
});

app.post('/api/analytics/organizations', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim().slice(0, 160);
    if (!name) {
      return res.status(400).json({ error: 'Organization name is required.' });
    }
    const now = new Date().toISOString();
    const orgId = String(body.orgId || `org-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const planTier = ['free', 'pro', 'team', 'enterprise'].includes(body.planTier) ? body.planTier : 'pro';
    const org: RuntimeOrganization = {
      orgId,
      name,
      industry: String(body.industry || 'Solo Studio & Consulting').slice(0, 80),
      planTier,
      seatCount: Math.max(1, Number(body.seatCount) || 1),
      monthlyRevenueUsd: Math.max(0, Number(body.monthlyRevenueUsd) ?? (planTier === 'pro' ? 15 : planTier === 'team' ? 39 : planTier === 'enterprise' ? 999 : 0)),
      status: ['active', 'trial', 'paused', 'churned'].includes(body.status) ? body.status : 'active',
      ownerUserId: String(body.ownerUserId || 'admin').slice(0, 128),
      billingEmail: body.billingEmail ? String(body.billingEmail).slice(0, 254) : undefined,
      notes: body.notes ? String(body.notes).slice(0, 500) : undefined,
      createdAt: now,
      updatedAt: now,
    };
    const existingIdx = runtimeOrganizations.findIndex((o) => o.orgId === orgId);
    if (existingIdx >= 0) {
      runtimeOrganizations[existingIdx] = org;
    } else {
      runtimeOrganizations.unshift(org);
    }
    res.status(201).json({ organization: org });
  } catch (err: any) {
    res.status(500).json({ error: sanitizePublicError(err, 'Failed to save organization') });
  }
});

app.patch('/api/analytics/organizations/:orgId', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const { orgId } = req.params;
  const idx = runtimeOrganizations.findIndex((o) => o.orgId === orgId);
  if (idx < 0) {
    return res.status(404).json({ error: 'Organization not found.' });
  }
  const updates = req.body || {};
  runtimeOrganizations[idx] = {
    ...runtimeOrganizations[idx],
    ...(updates.name ? { name: String(updates.name).slice(0, 160) } : {}),
    ...(updates.industry ? { industry: String(updates.industry).slice(0, 80) } : {}),
    ...(updates.planTier && ['free', 'pro', 'team', 'enterprise'].includes(updates.planTier) ? { planTier: updates.planTier } : {}),
    ...(updates.status && ['active', 'trial', 'paused', 'churned'].includes(updates.status) ? { status: updates.status } : {}),
    ...(updates.seatCount !== undefined ? { seatCount: Math.max(1, Number(updates.seatCount) || 1) } : {}),
    ...(updates.monthlyRevenueUsd !== undefined ? { monthlyRevenueUsd: Math.max(0, Number(updates.monthlyRevenueUsd) || 0) } : {}),
    ...(updates.billingEmail !== undefined ? { billingEmail: String(updates.billingEmail).slice(0, 254) } : {}),
    ...(updates.notes !== undefined ? { notes: String(updates.notes).slice(0, 500) } : {}),
    updatedAt: new Date().toISOString(),
  };
  res.json({ organization: runtimeOrganizations[idx] });
});

app.delete('/api/analytics/organizations/:orgId', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const { orgId } = req.params;
  const idx = runtimeOrganizations.findIndex((o) => o.orgId === orgId);
  if (idx >= 0) {
    runtimeOrganizations.splice(idx, 1);
  }
  res.json({ ok: true });
});

// ==========================================
// PAYMENT GATEWAYS (PAYPAL USD ORDERS V2), ADSENSE & NOTIFICATIONS
// ==========================================
interface RuntimePayoutConfig {
  upiId: string;
  payeeName: string;
  bankName?: string;
  accountHolder?: string;
  accountNumber?: string;
  ifscCode?: string;
  razorpayEnabled?: boolean;
  razorpayEnvironment?: 'test' | 'live';
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
  paypalEnabled?: boolean;
  paypalEnvironment?: 'sandbox' | 'live';
  paypalClientId?: string;
  paypalClientSecret?: string;
  paypalMerchantEmail?: string;
  updatedAt?: string;
}

const PAYOUT_CONFIG_FILE = migrateRootJsonToDataDir('.liddy_payout_config.json', 'payout_config.json');

function loadInitialPayoutConfig(): RuntimePayoutConfig {
  try {
    if (fs.existsSync(PAYOUT_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PAYOUT_CONFIG_FILE, 'utf8'));
      const rpKeyId = raw?.razorpayKeyId ? String(raw.razorpayKeyId).trim().slice(0, 200) : '';
      const rpSecret = raw?.razorpayKeySecret ? String(raw.razorpayKeySecret).trim().slice(0, 200) : '';
      return {
        upiId: String(raw?.upiId || '').trim().slice(0, 120),
        payeeName: String(raw?.payeeName || '').trim().slice(0, 120),
        bankName: raw?.bankName ? String(raw.bankName).trim().slice(0, 120) : '',
        accountHolder: raw?.accountHolder ? String(raw.accountHolder).trim().slice(0, 120) : '',
        accountNumber: raw?.accountNumber ? String(raw.accountNumber).trim().slice(0, 40) : '',
        ifscCode: raw?.ifscCode ? String(raw.ifscCode).trim().toUpperCase().slice(0, 32) : '',
        razorpayEnabled: Boolean(raw?.razorpayEnabled ?? Boolean(rpKeyId && rpSecret)),
        razorpayEnvironment: raw?.razorpayEnvironment === 'live' ? 'live' : 'test',
        razorpayKeyId: rpKeyId,
        razorpayKeySecret: rpSecret,
        razorpayWebhookSecret: raw?.razorpayWebhookSecret ? String(raw.razorpayWebhookSecret).trim().slice(0, 200) : '',
        paypalEnabled: Boolean(raw?.paypalEnabled ?? Boolean(raw?.paypalClientId)),
        paypalEnvironment: raw?.paypalEnvironment === 'live' ? 'live' : 'sandbox',
        paypalClientId: raw?.paypalClientId ? String(raw.paypalClientId).trim().slice(0, 200) : '',
        paypalClientSecret: raw?.paypalClientSecret ? String(raw.paypalClientSecret).trim().slice(0, 200) : '',
        paypalMerchantEmail: raw?.paypalMerchantEmail ? String(raw.paypalMerchantEmail).trim().slice(0, 254) : '',
        updatedAt: raw?.updatedAt ? String(raw.updatedAt) : undefined,
      };
    }
  } catch {}
  return {
    upiId: '',
    payeeName: '',
    bankName: '',
    accountHolder: '',
    accountNumber: '',
    ifscCode: '',
    razorpayEnabled: false,
    razorpayEnvironment: 'test',
    razorpayKeyId: '',
    razorpayKeySecret: '',
    razorpayWebhookSecret: '',
    paypalEnabled: false,
    paypalEnvironment: 'sandbox',
    paypalClientId: '',
    paypalClientSecret: '',
    paypalMerchantEmail: '',
  };
}

let runtimePayoutConfig: RuntimePayoutConfig = loadInitialPayoutConfig();

function getEffectivePayoutConfig(): RuntimePayoutConfig {
  const rpKeyId = (runtimePayoutConfig.razorpayKeyId || process.env.RAZORPAY_KEY_ID || '').trim();
  const rpSecret = (runtimePayoutConfig.razorpayKeySecret || process.env.RAZORPAY_KEY_SECRET || '').trim();
  const rpWebhook = (runtimePayoutConfig.razorpayWebhookSecret || process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const rpEnv: 'test' | 'live' =
    runtimePayoutConfig.razorpayKeyId
      ? runtimePayoutConfig.razorpayEnvironment === 'live'
        ? 'live'
        : 'test'
      : rpKeyId.startsWith('rzp_live_')
      ? 'live'
      : 'test';

  const ppClientId = (runtimePayoutConfig.paypalClientId || process.env.PAYPAL_CLIENT_ID || '').trim();
  const ppSecret = (runtimePayoutConfig.paypalClientSecret || process.env.PAYPAL_CLIENT_SECRET || '').trim();
  const ppEnv: 'sandbox' | 'live' =
    runtimePayoutConfig.paypalClientId
      ? runtimePayoutConfig.paypalEnvironment === 'live'
        ? 'live'
        : 'sandbox'
      : process.env.PAYPAL_ENV === 'live'
      ? 'live'
      : 'sandbox';

  return {
    ...runtimePayoutConfig,
    razorpayKeyId: rpKeyId,
    razorpayKeySecret: rpSecret,
    razorpayWebhookSecret: rpWebhook,
    razorpayEnvironment: rpEnv,
    razorpayEnabled: Boolean(runtimePayoutConfig.razorpayEnabled || (rpKeyId && rpSecret)),
    paypalClientId: ppClientId,
    paypalClientSecret: ppSecret,
    paypalEnvironment: ppEnv,
    paypalEnabled: Boolean(runtimePayoutConfig.paypalEnabled || (ppClientId && ppSecret)),
  };
}

function persistPayoutConfig(next: RuntimePayoutConfig) {
  runtimePayoutConfig = next;
  try {
    ensureDataDir();
    fs.writeFileSync(PAYOUT_CONFIG_FILE, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.warn('[Payout Config] Could not write runtime payout config file:', err);
  }
}

interface RuntimeNotificationsConfig {
  emailProvider: 'none' | 'resend' | 'smtp';
  resendApiKey: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  emailFrom: string;
  updatedAt?: string;
}

const NOTIFICATIONS_CONFIG_FILE = migrateRootJsonToDataDir('.liddy_notifications_config.json', 'notifications_config.json');

function loadInitialNotificationsConfig(): RuntimeNotificationsConfig {
  try {
    if (fs.existsSync(NOTIFICATIONS_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(NOTIFICATIONS_CONFIG_FILE, 'utf8'));
      const provider = raw?.emailProvider === 'resend' || raw?.emailProvider === 'smtp' ? raw.emailProvider : 'none';
      const portNum = Number(raw?.smtpPort);
      return {
        emailProvider: provider,
        resendApiKey: String(raw?.resendApiKey || '').trim().slice(0, 250),
        smtpHost: String(raw?.smtpHost || '').trim().slice(0, 200),
        smtpPort: Number.isFinite(portNum) && portNum > 0 ? Math.min(65535, Math.round(portNum)) : 587,
        smtpSecure: Boolean(raw?.smtpSecure),
        smtpUser: String(raw?.smtpUser || '').trim().slice(0, 200),
        smtpPass: String(raw?.smtpPass || '').trim().slice(0, 250),
        emailFrom: String(raw?.emailFrom || '').trim().slice(0, 200),
        updatedAt: raw?.updatedAt ? String(raw.updatedAt) : undefined,
      };
    }
  } catch {}
  return {
    emailProvider: 'none',
    resendApiKey: '',
    smtpHost: '',
    smtpPort: 587,
    smtpSecure: false,
    smtpUser: '',
    smtpPass: '',
    emailFrom: '',
  };
}

let runtimeNotificationsConfig: RuntimeNotificationsConfig = loadInitialNotificationsConfig();

function getEffectiveNotificationsConfig(): RuntimeNotificationsConfig {
  const resendKey = (runtimeNotificationsConfig.resendApiKey || process.env.RESEND_API_KEY || '').trim();
  const smtpHost = (runtimeNotificationsConfig.smtpHost || process.env.SMTP_HOST || '').trim();
  const smtpPort = runtimeNotificationsConfig.smtpHost
    ? runtimeNotificationsConfig.smtpPort
    : Number(process.env.SMTP_PORT || 587) || 587;
  const smtpSecure = runtimeNotificationsConfig.smtpHost
    ? runtimeNotificationsConfig.smtpSecure
    : process.env.SMTP_SECURE === 'true' || smtpPort === 465;
  const smtpUser = (runtimeNotificationsConfig.smtpUser || process.env.SMTP_USER || '').trim();
  const smtpPass = (runtimeNotificationsConfig.smtpPass || process.env.SMTP_PASS || '').trim();
  const emailFrom = (
    runtimeNotificationsConfig.emailFrom ||
    process.env.RESEND_FROM_EMAIL ||
    process.env.EMAIL_FROM ||
    ''
  ).trim();

  let emailProvider: 'none' | 'resend' | 'smtp' = runtimeNotificationsConfig.emailProvider;
  if (emailProvider === 'none') {
    if (resendKey) emailProvider = 'resend';
    else if (smtpHost && smtpUser && smtpPass) emailProvider = 'smtp';
  }

  return {
    emailProvider,
    resendApiKey: resendKey,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    emailFrom,
    updatedAt: runtimeNotificationsConfig.updatedAt,
  };
}

function getPublicNotificationsConfig() {
  const eff = getEffectiveNotificationsConfig();
  const hasResendConfigured = Boolean(eff.resendApiKey);
  const hasSmtpConfigured = Boolean(eff.smtpHost && eff.smtpUser && eff.smtpPass);
  return {
    emailProvider: eff.emailProvider,
    hasResendConfigured,
    hasSmtpConfigured,
    emailFrom: eff.emailFrom || '',
    updatedAt: eff.updatedAt,
  };
}

function persistNotificationsConfig(next: RuntimeNotificationsConfig) {
  runtimeNotificationsConfig = next;
  try {
    ensureDataDir();
    fs.writeFileSync(NOTIFICATIONS_CONFIG_FILE, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.warn('[Notifications Config] Could not write notifications config file:', err);
  }
}

interface RuntimeAiImageConfig {
  aiHordeEnabled: boolean;
  aiHordeApiKey: string;
  cloudflareEnabled: boolean;
  cloudflareAccountId: string;
  cloudflareApiToken: string;
  huggingfaceEnabled: boolean;
  huggingfaceToken: string;
  queueTimeoutSec: number;
  updatedAt?: string;
}

const AI_IMAGE_CONFIG_FILE = migrateRootJsonToDataDir('.liddy_ai_image_config.json', 'ai_image_config.json');

function loadInitialAiImageConfig(): RuntimeAiImageConfig {
  try {
    if (fs.existsSync(AI_IMAGE_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(AI_IMAGE_CONFIG_FILE, 'utf8'));
      const timeoutNum = Number(raw?.queueTimeoutSec);
      return {
        aiHordeEnabled: raw?.aiHordeEnabled !== false,
        aiHordeApiKey: raw?.aiHordeApiKey ? String(raw.aiHordeApiKey).trim().slice(0, 120) : '',
        cloudflareEnabled: Boolean(raw?.cloudflareEnabled),
        cloudflareAccountId: raw?.cloudflareAccountId ? String(raw.cloudflareAccountId).trim().slice(0, 120) : '',
        cloudflareApiToken: raw?.cloudflareApiToken ? String(raw.cloudflareApiToken).trim().slice(0, 250) : '',
        huggingfaceEnabled: Boolean(raw?.huggingfaceEnabled),
        huggingfaceToken: raw?.huggingfaceToken ? String(raw.huggingfaceToken).trim().slice(0, 250) : '',
        queueTimeoutSec: Number.isFinite(timeoutNum) ? Math.min(90, Math.max(15, Math.round(timeoutNum))) : 45,
        updatedAt: raw?.updatedAt ? String(raw.updatedAt) : undefined,
      };
    }
  } catch {}
  return {
    aiHordeEnabled: true,
    aiHordeApiKey: '',
    cloudflareEnabled: false,
    cloudflareAccountId: '',
    cloudflareApiToken: '',
    huggingfaceEnabled: false,
    huggingfaceToken: '',
    queueTimeoutSec: 45,
  };
}

let runtimeAiImageConfig: RuntimeAiImageConfig = loadInitialAiImageConfig();

function persistAiImageConfig(next: RuntimeAiImageConfig) {
  runtimeAiImageConfig = next;
  try {
    ensureDataDir();
    fs.writeFileSync(AI_IMAGE_CONFIG_FILE, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.warn('[AI Image Config] Could not write runtime image config file:', err);
  }
}

function getPublicAiImageConfig() {
  const hasCloudflareConfigured = Boolean(
    runtimeAiImageConfig.cloudflareAccountId && runtimeAiImageConfig.cloudflareApiToken
  );
  const hasHuggingfaceConfigured = Boolean(runtimeAiImageConfig.huggingfaceToken);
  const hasAiHordeKey = Boolean(runtimeAiImageConfig.aiHordeApiKey);
  const activeTurboMode = Boolean(
    (runtimeAiImageConfig.cloudflareEnabled && hasCloudflareConfigured) ||
      (runtimeAiImageConfig.huggingfaceEnabled && hasHuggingfaceConfigured)
  );
  return {
    aiHordeEnabled: runtimeAiImageConfig.aiHordeEnabled,
    hasAiHordeKey,
    cloudflareEnabled: runtimeAiImageConfig.cloudflareEnabled,
    hasCloudflareConfigured,
    huggingfaceEnabled: runtimeAiImageConfig.huggingfaceEnabled,
    hasHuggingfaceConfigured,
    queueTimeoutSec: runtimeAiImageConfig.queueTimeoutSec,
    activeTurboMode,
    updatedAt: runtimeAiImageConfig.updatedAt,
  };
}

// ==========================================
// GOOGLE ADSENSE REAL MONETIZATION CONFIG STORE
// ==========================================
interface RuntimeAdSenseConfig {
  enabled: boolean;
  autoAds: boolean;
  clientId: string;
  landingSlotId: string;
  workspaceSlotId: string;
  updatedAt?: string;
}

const ADSENSE_CONFIG_FILE = path.join(DATA_DIR, 'adsense_config.json');

function loadInitialAdSenseConfig(): RuntimeAdSenseConfig {
  try {
    if (fs.existsSync(ADSENSE_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(ADSENSE_CONFIG_FILE, 'utf8'));
      return {
        enabled: Boolean(raw?.enabled),
        autoAds: Boolean(raw?.autoAds),
        clientId: String(raw?.clientId || '').trim().slice(0, 64),
        landingSlotId: String(raw?.landingSlotId || '').trim().slice(0, 40),
        workspaceSlotId: String(raw?.workspaceSlotId || '').trim().slice(0, 40),
        updatedAt: raw?.updatedAt ? String(raw.updatedAt) : undefined,
      };
    }
  } catch {}
  return {
    enabled: false,
    autoAds: false,
    clientId: String(process.env.ADSENSE_CLIENT_ID || '').trim().slice(0, 64),
    landingSlotId: String(process.env.ADSENSE_LANDING_SLOT_ID || '').trim().slice(0, 40),
    workspaceSlotId: String(process.env.ADSENSE_WORKSPACE_SLOT_ID || '').trim().slice(0, 40),
  };
}

let runtimeAdSenseConfig: RuntimeAdSenseConfig = loadInitialAdSenseConfig();

function getEffectiveAdSenseConfig(): RuntimeAdSenseConfig {
  const clientId = (runtimeAdSenseConfig.clientId || process.env.ADSENSE_CLIENT_ID || '').trim();
  const landingSlotId = (runtimeAdSenseConfig.landingSlotId || process.env.ADSENSE_LANDING_SLOT_ID || '').trim();
  const workspaceSlotId = (runtimeAdSenseConfig.workspaceSlotId || process.env.ADSENSE_WORKSPACE_SLOT_ID || '').trim();
  return {
    enabled: Boolean(runtimeAdSenseConfig.enabled && /^ca-pub-\d{10,20}$/.test(clientId)),
    autoAds: Boolean(runtimeAdSenseConfig.autoAds),
    clientId,
    landingSlotId,
    workspaceSlotId,
    updatedAt: runtimeAdSenseConfig.updatedAt,
  };
}

function persistAdSenseConfig(next: RuntimeAdSenseConfig) {
  runtimeAdSenseConfig = next;
  try {
    ensureDataDir();
    fs.writeFileSync(ADSENSE_CONFIG_FILE, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.warn('[AdSense Config] Could not persist AdSense config:', err);
  }
}

app.get('/api/adsense/config/public', (_req, res) => {
  res.json(getEffectiveAdSenseConfig());
});

app.get('/api/adsense/config', adminRateLimiter, async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  res.json({ adsenseConfig: getEffectiveAdSenseConfig() });
});

app.post('/api/adsense/config', adminRateLimiter, async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const body = req.body || {};
  const enabled = Boolean(body.enabled);
  const autoAds = Boolean(body.autoAds);
  const clientId = String(body.clientId || '').trim().slice(0, 64);
  const landingSlotId = String(body.landingSlotId || '').trim().slice(0, 40);
  const workspaceSlotId = String(body.workspaceSlotId || '').trim().slice(0, 40);

  if (clientId && !/^ca-pub-\d{10,20}$/.test(clientId)) {
    return res.status(400).json({ error: 'Publisher ID must match format ca-pub-XXXXXXXXXXXXXXXX.' });
  }
  if (landingSlotId && !/^\d{6,20}$/.test(landingSlotId)) {
    return res.status(400).json({ error: 'Landing Ad Slot ID must be numeric (6–20 digits).' });
  }
  if (workspaceSlotId && !/^\d{6,20}$/.test(workspaceSlotId)) {
    return res.status(400).json({ error: 'Workspace Ad Slot ID must be numeric (6–20 digits).' });
  }
  if (enabled && (!clientId || (!landingSlotId && !workspaceSlotId && !autoAds))) {
    return res.status(400).json({ error: 'Provide a valid AdSense Publisher ID and at least one Slot ID or Auto Ads.' });
  }

  const saved: RuntimeAdSenseConfig = {
    enabled,
    autoAds,
    clientId,
    landingSlotId,
    workspaceSlotId,
    updatedAt: new Date().toISOString(),
  };
  persistAdSenseConfig(saved);
  res.json({ ok: true, adsenseConfig: getEffectiveAdSenseConfig() });
});

// ==========================================
// SERVER-VERIFIED ENTITLEMENTS STORE
// ==========================================
interface RuntimeEntitlementRecord {
  userId: string;
  userEmail?: string;
  planTier: 'free' | 'pro' | 'enterprise';
  billingCycle: 'monthly' | 'quarterly' | 'annual' | 'lifetime' | null;
  adFree: boolean;
  planExpiresAt: string | null;
  grantedAt: string;
  paymentId: string;
}

const ENTITLEMENTS_FILE = path.join(DATA_DIR, 'entitlements.json');
const runtimeEntitlementsMap = new Map<string, RuntimeEntitlementRecord>();

function loadEntitlementsStore() {
  try {
    if (fs.existsSync(ENTITLEMENTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ENTITLEMENTS_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        parsed.forEach((rec: RuntimeEntitlementRecord) => {
          if (rec?.userId) runtimeEntitlementsMap.set(rec.userId, rec);
        });
      }
    }
  } catch {}
}

function saveEntitlementsStore() {
  try {
    ensureDataDir();
    fs.writeFileSync(ENTITLEMENTS_FILE, JSON.stringify(Array.from(runtimeEntitlementsMap.values()), null, 2), { mode: 0o600 });
  } catch {}
}

loadEntitlementsStore();

function grantEntitlementForPayment(payment: RuntimePaymentRecord): RuntimeEntitlementRecord {
  const durationDays =
    payment.billingCycle === 'monthly'
      ? 30
      : payment.billingCycle === 'quarterly'
      ? 90
      : payment.billingCycle === 'annual'
      ? 365
      : null;
  const planExpiresAt = durationDays ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString() : null;
  const rec: RuntimeEntitlementRecord = {
    userId: payment.userId,
    userEmail: payment.userEmail ? payment.userEmail.toLowerCase() : undefined,
    planTier: payment.planTier === 'enterprise' ? 'enterprise' : 'pro',
    billingCycle: payment.billingCycle,
    adFree: true,
    planExpiresAt,
    grantedAt: new Date().toISOString(),
    paymentId: payment.paymentId,
  };
  if (rec.userId && rec.userId !== 'guest') {
    runtimeEntitlementsMap.set(rec.userId, rec);
  }
  if (rec.userEmail) {
    runtimeEntitlementsMap.set(`email:${rec.userEmail}`, rec);
  }
  saveEntitlementsStore();
  return rec;
}

function getVerifiedEntitlement(uid?: string | null, email?: string | null): RuntimeEntitlementRecord | null {
  const now = Date.now();
  const candidates: Array<RuntimeEntitlementRecord | undefined> = [
    uid ? runtimeEntitlementsMap.get(uid) : undefined,
    email ? runtimeEntitlementsMap.get(`email:${email.toLowerCase()}`) : undefined,
  ];
  for (const rec of candidates) {
    if (!rec) continue;
    if (rec.planExpiresAt && Date.parse(rec.planExpiresAt) <= now) {
      continue;
    }
    return rec;
  }
  return null;
}

interface RuntimePaymentRecord {
  paymentId: string;
  userId: string;
  userEmail?: string;
  userName?: string;
  planTier: 'free' | 'pro' | 'enterprise';
  billingCycle: 'monthly' | 'quarterly' | 'annual' | 'lifetime';
  region: 'IN' | 'INTL';
  currency: 'USD';
  amount: number;
  amountUsdEquivalent: number;
  paymentRail: 'PAYPAL';
  connector: string;
  status: 'succeeded' | 'processing' | 'requires_action' | 'failed';
  referenceCode: string;
  createdAt: string;
}

interface RuntimePaymentIntentExtra {
  clientSecret: string;
  upiUri?: string;
  payeeName?: string;
  payeeUpiId?: string;
  payoutConfigured: boolean;
  razorpayOrderId?: string;
  paypalOrderId?: string;
}

const runtimePaymentIntents = new Map<string, RuntimePaymentRecord & RuntimePaymentIntentExtra>();
const runtimePaymentsLedger: RuntimePaymentRecord[] = [];
const runtimeCapturedOrders = new Set<string>();
const runtimeInvoiceOrders = new Map<
  string,
  {
    orderId: string;
    invoiceId: string;
    invoiceNumber: string;
    amount: number;
    currency: string;
    payeeEmail?: string;
    description: string;
    createdAt: string;
  }
>();

const PLAN_RATES = {
  monthly: { cycle: 'monthly' as const, planTier: 'pro' as const, amountUsd: 15 },
  quarterly: { cycle: 'quarterly' as const, planTier: 'pro' as const, amountUsd: 39 },
  annual: { cycle: 'annual' as const, planTier: 'pro' as const, amountUsd: 119 },
  lifetime: { cycle: 'lifetime' as const, planTier: 'enterprise' as const, amountUsd: 999 },
};

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildFormattedInvoiceEmailPayload(input: {
  recipientEmail: string;
  buyerName: string;
  referenceCode: string;
  invoiceNumber: string;
  date: string;
  items: Array<{ description: string; quantity: number; unitPrice: number; total: number }>;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  grandTotal: number;
  currency: string;
  paymentRail: string;
  connector?: string;
  senderName?: string;
  senderTaxId?: string;
  clientTaxId?: string;
  notes?: string;
}) {
  const cur = input.currency || 'USD';
  const sym = cur === 'INR' ? '₹' : cur === 'EUR' ? '€' : cur === 'GBP' ? '£' : '$';
  const fmt = (n: number) => `${sym}${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const subject = `Invoice & Payment Receipt — ${input.invoiceNumber || input.referenceCode} (${fmt(input.grandTotal)})`;
  const rowsHtml = (input.items || [])
    .map(
      (item) => `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e5e5;color:#111111;font-size:13px;">${escapeHtml(item.description)}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e5e5;color:#525252;font-size:13px;text-align:right;">${Number(item.quantity) || 1}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e5e5;color:#525252;font-size:13px;text-align:right;">${fmt(item.unitPrice)}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5e5e5;color:#111111;font-size:13px;font-weight:600;text-align:right;">${fmt(item.total)}</td>
      </tr>`
    )
    .join('');

  const htmlBody = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111111;">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e5e5;border-radius:12px;overflow:hidden;">
    <div style="padding:24px 28px;border-bottom:1px solid #e5e5e5;background:#fafafa;">
      <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#737373;font-weight:700;">Liddy Financial Workspace · Official Receipt</div>
      <h1 style="margin:8px 0 4px;font-size:22px;font-weight:700;color:#111111;">Payment Confirmed</h1>
      <div style="font-size:13px;color:#525252;">Invoice <strong>${escapeHtml(input.invoiceNumber || input.referenceCode)}</strong> · Issued ${escapeHtml(input.date)}</div>
    </div>
    <div style="padding:24px 28px;">
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:13px;">
        <tr>
          <td style="vertical-align:top;width:50%;padding-right:12px;">
            <div style="font-size:11px;text-transform:uppercase;color:#737373;font-weight:700;margin-bottom:4px;">Billed To</div>
            <div style="font-weight:600;color:#111111;">${escapeHtml(input.buyerName || 'Valued Customer')}</div>
            <div style="color:#525252;">${escapeHtml(input.recipientEmail)}</div>
            ${input.clientTaxId ? `<div style="color:#525252;margin-top:2px;">Tax ID / GSTIN: ${escapeHtml(input.clientTaxId)}</div>` : ''}
          </td>
          <td style="vertical-align:top;width:50%;text-align:right;">
            <div style="font-size:11px;text-transform:uppercase;color:#737373;font-weight:700;margin-bottom:4px;">From</div>
            <div style="font-weight:600;color:#111111;">${escapeHtml(input.senderName || 'Liddy Workspace Billing')}</div>
            ${input.senderTaxId ? `<div style="color:#525252;">Tax ID / GSTIN: ${escapeHtml(input.senderTaxId)}</div>` : ''}
            <div style="color:#525252;margin-top:4px;">Rail: ${escapeHtml(input.paymentRail)}</div>
            <div style="color:#737373;font-size:12px;">Ref: ${escapeHtml(input.referenceCode)}</div>
          </td>
        </tr>
      </table>

      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
        <thead>
          <tr style="background:#fafafa;border-top:1px solid #e5e5e5;border-bottom:1px solid #e5e5e5;">
            <th style="padding:10px 8px;text-align:left;font-size:11px;text-transform:uppercase;color:#737373;">Description</th>
            <th style="padding:10px 8px;text-align:right;font-size:11px;text-transform:uppercase;color:#737373;">Qty</th>
            <th style="padding:10px 8px;text-align:right;font-size:11px;text-transform:uppercase;color:#737373;">Unit</th>
            <th style="padding:10px 8px;text-align:right;font-size:11px;text-transform:uppercase;color:#737373;">Amount</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div style="margin-left:auto;max-width:260px;font-size:13px;">
        <div style="display:flex;justify-content:space-between;padding:4px 0;color:#525252;">
          <span>Subtotal</span><span>${fmt(input.subtotal)}</span>
        </div>
        ${input.discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:#16a34a;"><span>Discount</span><span>-${fmt(input.discountTotal)}</span></div>` : ''}
        ${input.taxTotal > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:#525252;"><span>Tax / GST</span><span>${fmt(input.taxTotal)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;padding:10px 0 4px;margin-top:6px;border-top:2px solid #111111;font-weight:700;font-size:16px;color:#111111;">
          <span>Total Paid</span><span>${fmt(input.grandTotal)}</span>
        </div>
      </div>

      ${input.notes ? `<div style="margin-top:20px;padding:12px 14px;background:#fafafa;border:1px solid #e5e5e5;border-radius:8px;font-size:12px;color:#525252;">${escapeHtml(input.notes)}</div>` : ''}
    </div>
    <div style="padding:16px 28px;border-top:1px solid #e5e5e5;font-size:11px;color:#737373;background:#fafafa;">
      Verified settlement via ${escapeHtml(input.connector || 'Hyperswitch Router')} · Keep this receipt for accounting &amp; tax filing.
    </div>
  </div>
</body>
</html>`;

  const emlContent = [
    `From: ${input.senderName || 'Liddy Billing'} <billing@liddy.finance>`,
    `To: ${input.recipientEmail}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    htmlBody,
  ].join('\r\n');

  const gmailRawBase64Url = Buffer.from(emlContent, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return { subject, htmlBody, emlContent, gmailRawBase64Url };
}

function sanitizeAdminPayoutConfig(eff: RuntimePayoutConfig) {
  const hasRazorpay = Boolean(eff.razorpayKeyId && eff.razorpayKeySecret);
  const hasPaypal = Boolean(eff.paypalClientId && eff.paypalClientSecret);
  const acct = eff.accountNumber || '';
  return {
    upiId: eff.upiId || '',
    payeeName: eff.payeeName || '',
    bankName: eff.bankName || '',
    accountHolder: eff.accountHolder || '',
    accountNumber: '',
    accountNumberLast4: acct ? acct.slice(-4) : '',
    hasAccountNumber: Boolean(acct),
    ifscCode: eff.ifscCode || '',
    razorpayEnabled: Boolean(eff.razorpayEnabled && hasRazorpay),
    razorpayEnvironment: eff.razorpayEnvironment === 'live' ? 'live' : 'test',
    razorpayKeyId: eff.razorpayKeyId || '',
    razorpayKeySecret: '',
    razorpayKeySecretMasked: maskSecret(eff.razorpayKeySecret),
    razorpayWebhookSecret: '',
    razorpayWebhookSecretMasked: maskSecret(eff.razorpayWebhookSecret),
    hasRazorpayWebhookSecret: Boolean(eff.razorpayWebhookSecret),
    hasRazorpayConfigured: hasRazorpay,
    paypalEnabled: Boolean(eff.paypalEnabled && hasPaypal),
    paypalEnvironment: eff.paypalEnvironment === 'live' ? 'live' : 'sandbox',
    paypalClientId: eff.paypalClientId || '',
    paypalClientSecret: '',
    paypalClientSecretMasked: maskSecret(eff.paypalClientSecret),
    paypalMerchantEmail: eff.paypalMerchantEmail || '',
    hasPaypalConfigured: hasPaypal,
    updatedAt: eff.updatedAt,
  };
}

app.get('/api/payments/payout-config', adminRateLimiter, async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const eff = getEffectivePayoutConfig();
  const hasRazorpay = Boolean(eff.razorpayKeyId && eff.razorpayKeySecret);
  const hasPaypal = Boolean(eff.paypalClientId && eff.paypalClientSecret);
  res.json({
    payoutConfig: sanitizeAdminPayoutConfig(eff),
    hasPayoutConfigured: Boolean(hasRazorpay || hasPaypal || eff.upiId || eff.accountNumber),
    hasRazorpayConfigured: hasRazorpay,
    hasPaypalConfigured: hasPaypal,
  });
});

app.get('/api/payments/payout-config/public', (_req, res) => {
  const eff = getEffectivePayoutConfig();
  const acct = eff.accountNumber || '';
  const hasRazorpay = Boolean(eff.razorpayKeyId && eff.razorpayKeySecret);
  const hasPaypal = Boolean(eff.paypalClientId && eff.paypalClientSecret);
  res.json({
    upiId: eff.upiId || '',
    payeeName: eff.payeeName || '',
    bankName: eff.bankName || '',
    accountNumberLast4: acct ? acct.slice(-4) : '',
    razorpayEnabled: Boolean(eff.razorpayEnabled && hasRazorpay),
    razorpayEnvironment: eff.razorpayEnvironment === 'live' ? 'live' : 'test',
    razorpayKeyId: eff.razorpayKeyId || '',
    hasRazorpayConfigured: hasRazorpay,
    paypalEnabled: Boolean(eff.paypalEnabled && hasPaypal),
    paypalEnvironment: eff.paypalEnvironment === 'live' ? 'live' : 'sandbox',
    paypalClientId: eff.paypalClientId || '',
    paypalMerchantEmail: eff.paypalMerchantEmail || '',
    hasPaypalConfigured: hasPaypal,
    hasPayoutConfigured: Boolean(hasRazorpay || hasPaypal || eff.upiId || eff.accountNumber),
    updatedAt: eff.updatedAt,
  });
});

async function handleSaveAdminPayoutConfig(req: express.Request, res: express.Response) {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  try {
    const body = req.body || {};
    const existingEff = getEffectivePayoutConfig();
    const resolveSecretInput = (incoming: unknown, existingVal: string | undefined, maxLen = 200): string => {
      const clean = String(incoming || '').trim().slice(0, maxLen);
      if (!clean || clean === '__KEEP_EXISTING__' || clean.startsWith('••••')) {
        return String(existingVal || '').trim();
      }
      return clean;
    };

    const upiId = String(body.upiId || '').trim().slice(0, 120);
    const payeeName = String(body.payeeName || '').trim().slice(0, 120);
    const bankName = String(body.bankName || '').trim().slice(0, 120);
    const accountHolder = String(body.accountHolder || '').trim().slice(0, 120);
    const accountNumber = body.clearAccountNumber
      ? ''
      : resolveSecretInput(body.accountNumber, existingEff.accountNumber, 40);
    const ifscCode = String(body.ifscCode || '').trim().toUpperCase().slice(0, 32);

    const razorpayKeyId = String(body.razorpayKeyId || '').trim().slice(0, 200);
    const razorpayKeySecret = body.clearRazorpaySecret
      ? ''
      : resolveSecretInput(body.razorpayKeySecret, existingEff.razorpayKeySecret, 200);
    const razorpayWebhookSecret = body.clearRazorpayWebhookSecret
      ? ''
      : resolveSecretInput(body.razorpayWebhookSecret, existingEff.razorpayWebhookSecret, 200);
    const razorpayEnvironment: 'test' | 'live' =
      body.razorpayEnvironment === 'live' || razorpayKeyId.startsWith('rzp_live_') ? 'live' : 'test';
    const razorpayEnabled = typeof body.razorpayEnabled === 'boolean'
      ? body.razorpayEnabled
      : Boolean(razorpayKeyId && razorpayKeySecret);

    const paypalClientId = String(body.paypalClientId || '').trim().slice(0, 200);
    const paypalClientSecret = body.clearPaypalSecret
      ? ''
      : resolveSecretInput(body.paypalClientSecret, existingEff.paypalClientSecret, 200);
    const paypalEnvironment: 'sandbox' | 'live' = body.paypalEnvironment === 'live' ? 'live' : 'sandbox';
    const paypalMerchantEmail = String(body.paypalMerchantEmail || '').trim().slice(0, 254);
    const paypalEnabled = typeof body.paypalEnabled === 'boolean'
      ? body.paypalEnabled
      : Boolean(paypalClientId && paypalClientSecret);

    if (upiId && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(upiId)) {
      return res.status(400).json({ error: 'Enter a valid UPI ID (example: yourname@okicici).' });
    }
    if (paypalMerchantEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalMerchantEmail)) {
      return res.status(400).json({ error: 'Enter a valid PayPal merchant email address.' });
    }
    if (razorpayEnabled && (!razorpayKeyId || !razorpayKeySecret)) {
      return res.status(400).json({ error: 'Provide both your Razorpay Key ID and Key Secret to enable India UPI checkout.' });
    }
    if (paypalEnabled && (!paypalClientId || !paypalClientSecret)) {
      return res.status(400).json({ error: 'Provide both your PayPal Client ID and PayPal Client Secret to enable PayPal checkout.' });
    }
    if (!razorpayKeyId && !paypalClientId && !upiId && !accountNumber) {
      return res.status(400).json({ error: 'Provide Razorpay, PayPal, UPI, or bank credentials to receive customer payments.' });
    }
    if (!payeeName) {
      return res.status(400).json({ error: 'Enter a payee or business name.' });
    }

    const saved: RuntimePayoutConfig = {
      upiId,
      payeeName,
      bankName,
      accountHolder,
      accountNumber,
      ifscCode,
      razorpayEnabled,
      razorpayEnvironment,
      razorpayKeyId,
      razorpayKeySecret,
      razorpayWebhookSecret,
      paypalEnabled,
      paypalEnvironment,
      paypalClientId,
      paypalClientSecret,
      paypalMerchantEmail,
      updatedAt: new Date().toISOString(),
    };
    persistPayoutConfig(saved);
    res.json({ ok: true, payoutConfig: sanitizeAdminPayoutConfig(getEffectivePayoutConfig()) });
  } catch (err: any) {
    const safeErr = sanitizePublicError(err, 'Unable to save payout details.');
    recordFailure('error', 'Payments', 'POST /api/admin/payout-config', 500, safeErr);
    res.status(500).json({ error: safeErr });
  }
}

app.post('/api/payments/payout-config', adminRateLimiter, handleSaveAdminPayoutConfig);
app.get('/api/admin/payout-config', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const eff = getEffectivePayoutConfig();
  const hasRazorpay = Boolean(eff.razorpayKeyId && eff.razorpayKeySecret);
  const hasPaypal = Boolean(eff.paypalClientId && eff.paypalClientSecret);
  res.json({
    payoutConfig: sanitizeAdminPayoutConfig(eff),
    hasPayoutConfigured: Boolean(hasRazorpay || hasPaypal || eff.upiId || eff.accountNumber),
    hasRazorpayConfigured: hasRazorpay,
    hasPaypalConfigured: hasPaypal,
  });
});
app.post('/api/admin/payout-config', handleSaveAdminPayoutConfig);

// ==========================================
// REAL-TIME TRANSACTIONAL EMAIL NOTIFICATIONS
// ==========================================
interface ChannelDeliveryResult {
  status: 'sent' | 'not_configured' | 'failed';
  provider?: string;
  messageId?: string;
  detail?: string;
}

async function sendTransactionalEmail(input: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<ChannelDeliveryResult> {
  const cfg = getEffectiveNotificationsConfig();
  const recipient = String(input.to || '').trim();
  if (!isValidEmail(recipient)) {
    return { status: 'failed', detail: 'Invalid recipient email address.' };
  }

  if (cfg.emailProvider === 'resend' || (cfg.emailProvider !== 'smtp' && cfg.resendApiKey)) {
    if (!cfg.resendApiKey) {
      return { status: 'not_configured', provider: 'resend', detail: 'Resend API key is not configured.' };
    }
    const fromAddr = cfg.emailFrom || 'Liddy Billing <onboarding@resend.dev>';
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [recipient],
          subject: input.subject,
          html: input.html,
          ...(input.text ? { text: input.text } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.id) {
        return {
          status: 'failed',
          provider: 'resend',
          detail: data?.message || data?.error?.message || `Resend returned HTTP ${resp.status}`,
        };
      }
      return {
        status: 'sent',
        provider: 'resend',
        messageId: String(data.id),
        detail: `Delivered via Resend (${data.id})`,
      };
    } catch (err: any) {
      return {
        status: 'failed',
        provider: 'resend',
        detail: err?.message || 'Network error calling Resend API.',
      };
    }
  }

  if (cfg.emailProvider === 'smtp' || (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass)) {
    if (!cfg.smtpHost || !cfg.smtpUser || !cfg.smtpPass) {
      return { status: 'not_configured', provider: 'smtp', detail: 'SMTP host/user/password are incomplete.' };
    }
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort || 587,
        secure: Boolean(cfg.smtpSecure),
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
      });
      const info = await transporter.sendMail({
        from: cfg.emailFrom || `Liddy Billing <${cfg.smtpUser}>`,
        to: recipient,
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
      });
      return {
        status: 'sent',
        provider: 'smtp',
        messageId: String(info?.messageId || ''),
        detail: `Delivered via SMTP (${info?.messageId || cfg.smtpHost})`,
      };
    } catch (err: any) {
      return {
        status: 'failed',
        provider: 'smtp',
        detail: err?.message || 'SMTP delivery failed.',
      };
    }
  }

  return {
    status: 'not_configured',
    detail: 'No email delivery provider (Resend or SMTP) is configured in Admin.',
  };
}

async function dispatchPostPaymentConfirmations(params: {
  payment: RuntimePaymentRecord;
  recipientEmail: string;
  receiptPayload: ReturnType<typeof buildFormattedInvoiceEmailPayload>;
}): Promise<{ email: ChannelDeliveryResult }> {
  const planTitle = formatServerPlanTitle(params.payment.planTier, params.payment.billingCycle);
  const summaryText = `Liddy Payment Confirmed: $${params.payment.amount} USD paid via PayPal for ${planTitle}. Ref: ${params.payment.referenceCode}. Thank you!`;

  const emailRes = await sendTransactionalEmail({
    to: params.recipientEmail,
    subject: params.receiptPayload.subject,
    html: params.receiptPayload.htmlBody,
    text: summaryText,
  });

  return { email: emailRes };
}

function sanitizeAdminNotificationsConfig(eff: RuntimeNotificationsConfig) {
  return {
    ...getPublicNotificationsConfig(),
    emailProvider: eff.emailProvider,
    resendApiKey: '',
    resendApiKeyMasked: maskSecret(eff.resendApiKey),
    smtpHost: eff.smtpHost || '',
    smtpPort: eff.smtpPort || 587,
    smtpSecure: Boolean(eff.smtpSecure),
    smtpUser: eff.smtpUser || '',
    smtpPass: '',
    smtpPassMasked: maskSecret(eff.smtpPass),
    emailFrom: eff.emailFrom || '',
    updatedAt: eff.updatedAt,
  };
}

function sanitizeAdminAiImageConfig(cfg: RuntimeAiImageConfig) {
  return {
    ...getPublicAiImageConfig(),
    aiHordeEnabled: cfg.aiHordeEnabled,
    aiHordeApiKey: '',
    aiHordeApiKeyMasked: maskSecret(cfg.aiHordeApiKey),
    cloudflareEnabled: cfg.cloudflareEnabled,
    cloudflareAccountId: cfg.cloudflareAccountId || '',
    cloudflareApiToken: '',
    cloudflareApiTokenMasked: maskSecret(cfg.cloudflareApiToken),
    huggingfaceEnabled: cfg.huggingfaceEnabled,
    huggingfaceToken: '',
    huggingfaceTokenMasked: maskSecret(cfg.huggingfaceToken),
    queueTimeoutSec: cfg.queueTimeoutSec,
    updatedAt: cfg.updatedAt,
  };
}

app.get('/api/notifications/config/public', (_req, res) => {
  res.json(getPublicNotificationsConfig());
});

app.get('/api/admin/notifications-config', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const eff = getEffectiveNotificationsConfig();
  res.json({
    notificationsConfig: sanitizeAdminNotificationsConfig(eff),
  });
});

app.post('/api/admin/notifications-config', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  try {
    const body = req.body || {};
    const existingEff = getEffectiveNotificationsConfig();
    const resolveNotifSecret = (incoming: unknown, existingVal: string): string => {
      const clean = String(incoming || '').trim().slice(0, 250);
      if (!clean || clean === '__KEEP_EXISTING__' || clean.startsWith('••••')) {
        return String(existingVal || '').trim();
      }
      return clean;
    };
    const emailProvider =
      body.emailProvider === 'resend' || body.emailProvider === 'smtp' ? body.emailProvider : 'none';
    const resendApiKey = body.clearResendKey ? '' : resolveNotifSecret(body.resendApiKey, existingEff.resendApiKey);
    const smtpHost = String(body.smtpHost || '').trim().slice(0, 200);
    const smtpPort = Math.min(65535, Math.max(1, Number(body.smtpPort) || 587));
    const smtpSecure = Boolean(body.smtpSecure);
    const smtpUser = String(body.smtpUser || '').trim().slice(0, 200);
    const smtpPass = body.clearSmtpPass ? '' : resolveNotifSecret(body.smtpPass, existingEff.smtpPass);
    const emailFrom = String(body.emailFrom || '').trim().slice(0, 200);

    if (emailProvider === 'resend' && !resendApiKey) {
      return res.status(400).json({ error: 'Provide a Resend API Key to enable Resend email receipts.' });
    }
    if (emailProvider === 'smtp' && (!smtpHost || !smtpUser || !smtpPass)) {
      return res.status(400).json({ error: 'Provide SMTP host, username, and password to enable SMTP email receipts.' });
    }

    const saved: RuntimeNotificationsConfig = {
      emailProvider,
      resendApiKey,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      emailFrom,
      updatedAt: new Date().toISOString(),
    };
    persistNotificationsConfig(saved);
    const eff = getEffectiveNotificationsConfig();
    res.json({
      ok: true,
      notificationsConfig: sanitizeAdminNotificationsConfig(eff),
    });
  } catch (err: any) {
    res.status(500).json({ error: sanitizePublicError(err, 'Unable to save notifications settings.') });
  }
});

app.post('/api/admin/notifications/test', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const testEmail = String(req.body?.email || '').trim();
  if (!testEmail) {
    return res.status(400).json({ error: 'Enter a recipient email address to send a test receipt.' });
  }

  const emailResult: ChannelDeliveryResult = await sendTransactionalEmail({
    to: testEmail,
    subject: 'Liddy Admin Notification Test — Email Receipts Active',
    html: '<p>Your <strong>Liddy Financial</strong> post-payment email confirmation pipeline is live and verified.</p>',
    text: 'Your Liddy Financial post-payment email confirmation pipeline is live and verified.',
  });

  res.json({ ok: true, email: emailResult });
});

app.get('/api/ai/image-config/public', (_req, res) => {
  res.json(getPublicAiImageConfig());
});

app.get('/api/admin/ai-image-config', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  res.json({
    aiImageConfig: sanitizeAdminAiImageConfig(runtimeAiImageConfig),
  });
});

app.post('/api/admin/ai-image-config', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  try {
    const body = req.body || {};
    const timeoutNum = Number(body.queueTimeoutSec);
    const resolveImageSecret = (incoming: unknown, existingVal: string, maxLen = 250): string => {
      const clean = String(incoming || '').trim().slice(0, maxLen);
      if (!clean || clean === '__KEEP_EXISTING__' || clean.startsWith('••••')) {
        return String(existingVal || '').trim();
      }
      return clean;
    };
    const saved: RuntimeAiImageConfig = {
      aiHordeEnabled: body.aiHordeEnabled !== false,
      aiHordeApiKey: body.clearAiHordeKey
        ? ''
        : resolveImageSecret(body.aiHordeApiKey, runtimeAiImageConfig.aiHordeApiKey, 120),
      cloudflareEnabled: Boolean(body.cloudflareEnabled),
      cloudflareAccountId: String(body.cloudflareAccountId || '').trim().slice(0, 120),
      cloudflareApiToken: body.clearCloudflareToken
        ? ''
        : resolveImageSecret(body.cloudflareApiToken, runtimeAiImageConfig.cloudflareApiToken, 250),
      huggingfaceEnabled: Boolean(body.huggingfaceEnabled),
      huggingfaceToken: body.clearHuggingfaceToken
        ? ''
        : resolveImageSecret(body.huggingfaceToken, runtimeAiImageConfig.huggingfaceToken, 250),
      queueTimeoutSec: Number.isFinite(timeoutNum) ? Math.min(90, Math.max(15, Math.round(timeoutNum))) : 45,
      updatedAt: new Date().toISOString(),
    };
    if (saved.cloudflareEnabled && (!saved.cloudflareAccountId || !saved.cloudflareApiToken)) {
      return res.status(400).json({ error: 'Provide both Cloudflare Account ID and API Token to enable Cloudflare FLUX.' });
    }
    if (saved.huggingfaceEnabled && !saved.huggingfaceToken) {
      return res.status(400).json({ error: 'Provide a Hugging Face Access Token to enable Hugging Face FLUX.' });
    }
    persistAiImageConfig(saved);
    res.json({
      ok: true,
      aiImageConfig: sanitizeAdminAiImageConfig(saved),
    });
  } catch (err: any) {
    const safeErr = sanitizePublicError(err, 'Unable to save image engine configuration.');
    recordFailure('error', 'AI', 'POST /api/admin/ai-image-config', 500, safeErr);
    res.status(500).json({ error: safeErr });
  }
});

app.post('/api/admin/ai-image-probe', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const results: Record<string, any> = {
    checkedAt: new Date().toISOString(),
  };

  // Probe AI Horde active workers
  try {
    const resp = await fetch('https://aihorde.net/api/v2/status/models?type=image', {
      headers: { 'Client-Agent': 'LiddyVisionStudio:1.0:rupk03793@gmail.com' },
      signal: AbortSignal.timeout(8000),
    });
    if (resp.ok) {
      const models = (await resp.json().catch(() => [])) as any[];
      const active = Array.isArray(models) ? models.filter((m) => Number(m?.count || 0) > 0) : [];
      const totalWorkers = active.reduce((sum, m) => sum + Number(m?.count || 0), 0);
      results.aiHorde = {
        ok: true,
        enabled: runtimeAiImageConfig.aiHordeEnabled,
        activeModelsCount: active.length,
        totalWorkerSlots: totalWorkers,
        topModels: active
          .sort((a, b) => Number(b.count || 0) - Number(a.count || 0))
          .slice(0, 6)
          .map((m) => `${m.name} (${m.count} GPU, ~${m.eta}s)`),
      };
    } else {
      results.aiHorde = { ok: false, status: resp.status, error: 'AI Horde status endpoint returned non-200.' };
    }
  } catch (err: any) {
    results.aiHorde = { ok: false, error: err?.message || 'Unable to reach AI Horde.' };
  }

  // Probe Cloudflare Workers AI token validity if configured
  if (runtimeAiImageConfig.cloudflareAccountId && runtimeAiImageConfig.cloudflareApiToken) {
    try {
      const cfResp = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(runtimeAiImageConfig.cloudflareAccountId)}/ai/models/search?per_page=1`,
        {
          headers: { Authorization: `Bearer ${runtimeAiImageConfig.cloudflareApiToken}` },
          signal: AbortSignal.timeout(7000),
        }
      );
      results.cloudflare = {
        ok: cfResp.ok,
        enabled: runtimeAiImageConfig.cloudflareEnabled,
        status: cfResp.status,
      };
    } catch (err: any) {
      results.cloudflare = { ok: false, enabled: runtimeAiImageConfig.cloudflareEnabled, error: err?.message || 'Cloudflare probe failed' };
    }
  } else {
    results.cloudflare = { ok: false, enabled: false, configured: false };
  }

  // Probe Hugging Face token validity if configured
  if (runtimeAiImageConfig.huggingfaceToken) {
    try {
      const hfResp = await fetch('https://huggingface.co/api/whoami-v2', {
        headers: { Authorization: `Bearer ${runtimeAiImageConfig.huggingfaceToken}` },
        signal: AbortSignal.timeout(7000),
      });
      const hfJson: any = await hfResp.json().catch(() => ({}));
      results.huggingface = {
        ok: hfResp.ok,
        enabled: runtimeAiImageConfig.huggingfaceEnabled,
        status: hfResp.status,
        account: hfJson?.name || undefined,
      };
    } catch (err: any) {
      results.huggingface = { ok: false, enabled: runtimeAiImageConfig.huggingfaceEnabled, error: err?.message || 'Hugging Face probe failed' };
    }
  } else {
    results.huggingface = { ok: false, enabled: false, configured: false };
  }

  res.json(results);
});

const COUNTRY_TO_CURRENCY: Record<string, { code: string; symbol: string; name: string }> = {
  US: { code: 'USD', symbol: '$', name: 'US Dollar' },
  IN: { code: 'INR', symbol: '₹', name: 'Indian Rupee' },
  GB: { code: 'GBP', symbol: '£', name: 'British Pound' },
  UK: { code: 'GBP', symbol: '£', name: 'British Pound' },
  DE: { code: 'EUR', symbol: '€', name: 'Euro' },
  FR: { code: 'EUR', symbol: '€', name: 'Euro' },
  IT: { code: 'EUR', symbol: '€', name: 'Euro' },
  ES: { code: 'EUR', symbol: '€', name: 'Euro' },
  NL: { code: 'EUR', symbol: '€', name: 'Euro' },
  BE: { code: 'EUR', symbol: '€', name: 'Euro' },
  AT: { code: 'EUR', symbol: '€', name: 'Euro' },
  IE: { code: 'EUR', symbol: '€', name: 'Euro' },
  PT: { code: 'EUR', symbol: '€', name: 'Euro' },
  FI: { code: 'EUR', symbol: '€', name: 'Euro' },
  GR: { code: 'EUR', symbol: '€', name: 'Euro' },
  JP: { code: 'JPY', symbol: '¥', name: 'Japanese Yen' },
  CN: { code: 'CNY', symbol: 'CN¥', name: 'Chinese Yuan' },
  HK: { code: 'HKD', symbol: 'HK$', name: 'Hong Kong Dollar' },
  SG: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar' },
  AU: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
  CA: { code: 'CAD', symbol: 'CA$', name: 'Canadian Dollar' },
  CH: { code: 'CHF', symbol: 'CHF ', name: 'Swiss Franc' },
  AE: { code: 'AED', symbol: 'AED ', name: 'UAE Dirham' },
  SA: { code: 'SAR', symbol: 'SAR ', name: 'Saudi Riyal' },
  BR: { code: 'BRL', symbol: 'R$', name: 'Brazilian Real' },
  MX: { code: 'MXN', symbol: 'MX$', name: 'Mexican Peso' },
  KR: { code: 'KRW', symbol: '₩', name: 'South Korean Won' },
  SE: { code: 'SEK', symbol: 'SEK ', name: 'Swedish Krona' },
  NO: { code: 'NOK', symbol: 'NOK ', name: 'Norwegian Krone' },
  DK: { code: 'DKK', symbol: 'DKK ', name: 'Danish Krone' },
  NZ: { code: 'NZD', symbol: 'NZ$', name: 'New Zealand Dollar' },
  ZA: { code: 'ZAR', symbol: 'R ', name: 'South African Rand' },
  ID: { code: 'IDR', symbol: 'Rp ', name: 'Indonesian Rupiah' },
  MY: { code: 'MYR', symbol: 'RM ', name: 'Malaysian Ringgit' },
  TH: { code: 'THB', symbol: '฿', name: 'Thai Baht' },
  PH: { code: 'PHP', symbol: '₱', name: 'Philippine Peso' },
  PL: { code: 'PLN', symbol: 'zł', name: 'Polish Zloty' },
  TR: { code: 'TRY', symbol: '₺', name: 'Turkish Lira' },
  IL: { code: 'ILS', symbol: '₪', name: 'Israeli Shekel' },
  NG: { code: 'NGN', symbol: '₦', name: 'Nigerian Naira' },
};

const TZ_TO_COUNTRY: Record<string, string> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Delhi': 'IN',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Zurich': 'CH',
  'Asia/Tokyo': 'JP',
  'Asia/Singapore': 'SG',
  'Asia/Hong_Kong': 'HK',
  'Asia/Dubai': 'AE',
  'Asia/Seoul': 'KR',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Sao_Paulo': 'BR',
  'America/Mexico_City': 'MX',
};

let fxRatesCache: {
  rates: Record<string, number>;
  source: string;
  updatedAt: string;
  expiresAt: number;
} | null = null;

async function fetchLiveUsdFxRates(): Promise<{ rates: Record<string, number>; source: string; updatedAt: string }> {
  if (fxRatesCache && fxRatesCache.expiresAt > Date.now()) {
    return {
      rates: fxRatesCache.rates,
      source: fxRatesCache.source,
      updatedAt: fxRatesCache.updatedAt,
    };
  }
  try {
    const resp = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(4500),
    });
    if (resp.ok) {
      const json: any = await resp.json().catch(() => null);
      if (json?.rates && typeof json.rates === 'object' && Number(json.rates.EUR || json.rates.INR) > 0) {
        const updatedAt = json.time_last_update_utc
          ? new Date(json.time_last_update_utc).toISOString()
          : new Date().toISOString();
        fxRatesCache = {
          rates: { USD: 1, ...json.rates },
          source: 'open.er-api.com',
          updatedAt,
          expiresAt: Date.now() + 20 * 60 * 1000,
        };
        return { rates: fxRatesCache.rates, source: fxRatesCache.source, updatedAt };
      }
    }
  } catch {}

  try {
    const resp2 = await fetch('https://api.frankfurter.app/latest?from=USD', {
      signal: AbortSignal.timeout(4500),
    });
    if (resp2.ok) {
      const json2: any = await resp2.json().catch(() => null);
      if (json2?.rates && typeof json2.rates === 'object') {
        const updatedAt = new Date().toISOString();
        fxRatesCache = {
          rates: { USD: 1, ...json2.rates },
          source: 'api.frankfurter.app',
          updatedAt,
          expiresAt: Date.now() + 20 * 60 * 1000,
        };
        return { rates: fxRatesCache.rates, source: fxRatesCache.source, updatedAt };
      }
    }
  } catch {}

  if (fxRatesCache) {
    return {
      rates: fxRatesCache.rates,
      source: fxRatesCache.source,
      updatedAt: fxRatesCache.updatedAt,
    };
  }
  return {
    rates: { USD: 1 },
    source: 'unavailable',
    updatedAt: new Date().toISOString(),
  };
}

async function resolveVisitorCountry(req: express.Request): Promise<{ countryCode: string; countryName: string; source: string }> {
  const headerCandidates = [
    req.headers['cf-ipcountry'],
    req.headers['x-vercel-ip-country'],
    req.headers['x-appengine-country'],
    req.headers['x-country-code'],
    req.headers['x-geo-country'],
    req.headers['x-client-country'],
  ];
  for (const raw of headerCandidates) {
    const code = String(raw || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
      return { countryCode: code, countryName: code, source: 'header' };
    }
  }

  const tzHint = String(req.query.tz || '').trim();
  const forwardedFor = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const rawIp = forwardedFor || req.socket?.remoteAddress || '';
  const cleanIp = rawIp.replace(/^::ffff:/, '').trim();
  const isPrivateIp =
    !cleanIp ||
    cleanIp === '::1' ||
    cleanIp === '127.0.0.1' ||
    cleanIp.startsWith('10.') ||
    cleanIp.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(cleanIp);

  if (!isPrivateIp) {
    try {
      const ipResp = await fetch(`https://ipapi.co/${encodeURIComponent(cleanIp)}/json/`, {
        signal: AbortSignal.timeout(2200),
      });
      if (ipResp.ok) {
        const data: any = await ipResp.json().catch(() => null);
        const code = String(data?.country_code || '').trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(code)) {
          return {
            countryCode: code,
            countryName: String(data?.country_name || code),
            source: 'ipapi',
          };
        }
      }
    } catch {}

    try {
      const ipWho = await fetch(`https://ipwho.is/${encodeURIComponent(cleanIp)}`, {
        signal: AbortSignal.timeout(2200),
      });
      if (ipWho.ok) {
        const data: any = await ipWho.json().catch(() => null);
        const code = String(data?.country_code || '').trim().toUpperCase();
        if (data?.success !== false && /^[A-Z]{2}$/.test(code)) {
          return {
            countryCode: code,
            countryName: String(data?.country || code),
            source: 'ipwhois',
          };
        }
      }
    } catch {}
  }

  if (tzHint && TZ_TO_COUNTRY[tzHint]) {
    const code = TZ_TO_COUNTRY[tzHint];
    return { countryCode: code, countryName: code, source: 'timezone' };
  }
  if (tzHint.includes('Kolkata') || tzHint.includes('Calcutta') || tzHint === 'Asia/Delhi' || tzHint === 'IST') {
    return { countryCode: 'IN', countryName: 'India', source: 'timezone' };
  }
  return { countryCode: 'US', countryName: 'United States', source: 'default' };
}

app.get('/api/geo/region', async (req, res) => {
  try {
    const geo = await resolveVisitorCountry(req);
    return res.json({
      region: geo.countryCode === 'IN' ? 'IN' : 'INTL',
      countryCode: geo.countryCode,
      countryName: geo.countryName,
      source: geo.source,
    });
  } catch {
    return res.json({ region: 'INTL', countryCode: 'US', countryName: 'United States', source: 'fallback' });
  }
});

app.get('/api/geo/currency', async (req, res) => {
  try {
    const [geo, fx] = await Promise.all([resolveVisitorCountry(req), fetchLiveUsdFxRates()]);
    const mapped = COUNTRY_TO_CURRENCY[geo.countryCode] || { code: 'USD', symbol: '$', name: 'US Dollar' };
    const rate = mapped.code === 'USD' ? 1 : Number(fx.rates[mapped.code] || 0);
    const resolvedCurrency = rate > 0 ? mapped : { code: 'USD', symbol: '$', name: 'US Dollar' };
    const resolvedRate = rate > 0 ? rate : 1;

    return res.json({
      region: geo.countryCode === 'IN' ? 'IN' : 'INTL',
      countryCode: geo.countryCode,
      countryName: geo.countryName,
      currencyCode: resolvedCurrency.code,
      currencySymbol: resolvedCurrency.symbol,
      currencyName: resolvedCurrency.name,
      usdToLocalRate: resolvedRate,
      fxRateFromUsd: resolvedRate,
      rateSource: fx.source,
      source: geo.source,
      updatedAt: fx.updatedAt,
    });
  } catch {
    return res.json({
      region: 'INTL',
      countryCode: 'US',
      countryName: 'United States',
      currencyCode: 'USD',
      currencySymbol: '$',
      currencyName: 'US Dollar',
      usdToLocalRate: 1,
      fxRateFromUsd: 1,
      rateSource: 'unavailable',
      source: 'fallback',
      updatedAt: new Date().toISOString(),
    });
  }
});

app.get('/api/payments/methods', (_req, res) => {
  res.json({
    gateway: 'PayPal Orders v2',
    country: 'INTL',
    currency: 'USD',
    rails: [{ rail: 'PAYPAL', label: 'PayPal (USD Global Checkout)', connector: 'paypal_checkout' }],
  });
});

function resolvePlanCharge(requestedTierRaw: string, requestedCycleRaw: string) {
  const tier = String(requestedTierRaw || '').toLowerCase();
  const cycle = String(requestedCycleRaw || '').toLowerCase();

  if (tier === 'enterprise' || cycle === 'lifetime') {
    return {
      planTier: 'enterprise' as const,
      billingCycle: 'lifetime' as const,
      currency: 'USD' as const,
      amount: PLAN_RATES.lifetime.amountUsd,
      amountUsdEquivalent: PLAN_RATES.lifetime.amountUsd,
    };
  }
  if (cycle === 'annual' || cycle === 'yearly') {
    return {
      planTier: 'pro' as const,
      billingCycle: 'annual' as const,
      currency: 'USD' as const,
      amount: PLAN_RATES.annual.amountUsd,
      amountUsdEquivalent: PLAN_RATES.annual.amountUsd,
    };
  }
  if (cycle === 'quarterly' || cycle === '3m' || cycle === '3_months') {
    return {
      planTier: 'pro' as const,
      billingCycle: 'quarterly' as const,
      currency: 'USD' as const,
      amount: PLAN_RATES.quarterly.amountUsd,
      amountUsdEquivalent: PLAN_RATES.quarterly.amountUsd,
    };
  }
  return {
    planTier: 'pro' as const,
    billingCycle: 'monthly' as const,
    currency: 'USD' as const,
    amount: PLAN_RATES.monthly.amountUsd,
    amountUsdEquivalent: PLAN_RATES.monthly.amountUsd,
  };
}

app.post('/api/payments/create-intent', async (req, res) => {
  try {
    const authUser = await verifyFirebaseUserToken(req);
    if (!authUser.ok || !authUser.uid) {
      return res.status(authUser.status || 401).json({ error: authUser.error || 'Sign in required to initialize subscription checkout.' });
    }
    const body = req.body || {};
    const { planTier, billingCycle, currency, amount, amountUsdEquivalent } = resolvePlanCharge(
      body.planTier,
      body.billingCycle
    );
    const eff = getEffectivePayoutConfig();
    const hasPaypal = Boolean(eff.paypalClientId && eff.paypalClientSecret);
    const paymentId = cryptoSecureId('pay_usd_', 5);
    const clientSecret = `${paymentId}_secret_${crypto.randomBytes(8).toString('hex')}`;
    const referenceCode = `LID-USD-${cryptoAlphaCode(6)}`;

    const intent: RuntimePaymentRecord & RuntimePaymentIntentExtra = {
      paymentId,
      clientSecret,
      payeeName: (eff.payeeName || 'Liddy Workspace Billing').trim(),
      payoutConfigured: hasPaypal,
      userId: authUser.uid.slice(0, 128),
      userEmail: authUser.email ? authUser.email : body.userEmail ? String(body.userEmail).slice(0, 254) : undefined,
      userName: body.userName ? String(body.userName).slice(0, 120) : undefined,
      planTier,
      billingCycle,
      region: 'INTL',
      currency,
      amount,
      amountUsdEquivalent,
      paymentRail: 'PAYPAL',
      connector: 'paypal_checkout',
      status: 'requires_action',
      referenceCode,
      createdAt: new Date().toISOString(),
    };

    runtimePaymentIntents.set(paymentId, intent);
    res.status(201).json({
      ...intent,
      paypalConfigured: hasPaypal,
      paypalClientId: eff.paypalClientId || '',
      paypalEnvironment: eff.paypalEnvironment || 'sandbox',
      paypalMerchantEmail: eff.paypalMerchantEmail || '',
    });
  } catch (err: any) {
    res.status(500).json({ error: sanitizePublicError(err, 'Unable to initialize payment session.') });
  }
});

app.post('/api/payments/razorpay/create-order', (_req, res) => {
  res.status(410).json({
    error: 'All subscriptions are settled in USD via PayPal Orders v2. Use USD checkout instead.',
  });
});

app.post('/api/payments/razorpay/verify', (_req, res) => {
  res.status(410).json({
    error: 'Legacy INR Razorpay subscription billing has been retired in favor of USD PayPal checkout.',
  });
});

app.post('/api/payments/razorpay/webhook', (_req, res) => {
  res.status(410).json({ ok: false, error: 'Legacy INR subscription billing retired.' });
});

// ==========================================
// GLOBAL USD CHECKOUT: PAYPAL ORDERS V2 (CREATE & VERIFIED CAPTURE)
// ==========================================
function formatServerPlanTitle(planTier?: string, billingCycle?: string): string {
  if (planTier === 'enterprise' || billingCycle === 'lifetime') {
    return 'Liddy Enterprise';
  }
  if (billingCycle === 'annual') return 'Liddy Apex (Yearly)';
  if (billingCycle === 'quarterly') return 'Liddy Growth (3-Month)';
  if (billingCycle === 'monthly') return 'Liddy Plus (Monthly)';
  return 'Liddy Plus';
}

function resolvePayPalSafeOrigin(req: express.Request): string {
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : undefined;
  const rawOrigin = String(req.headers.origin || '').trim();
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(rawOrigin) && isAllowedCorsOrigin(rawOrigin, hostHeader)) {
    return rawOrigin;
  }
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedHost && (forwardedProto === 'https' || /\.run\.app$/i.test(forwardedHost))) {
    const candidate = `https://${forwardedHost}`;
    if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(candidate) && isAllowedCorsOrigin(candidate, undefined)) {
      return candidate;
    }
  }
  const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(envUrl)) {
    return envUrl;
  }
  return '';
}

function getPayPalApiBase(): string {
  const eff = getEffectivePayoutConfig();
  return eff.paypalEnvironment === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

async function generatePayPalAccessToken(): Promise<string> {
  const eff = getEffectivePayoutConfig();
  const clientId = (eff.paypalClientId || '').trim();
  const clientSecret = (eff.paypalClientSecret || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('PayPal Client ID and Client Secret must be saved in Admin first.');
  }
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const resp = await fetch(`${getPayPalApiBase()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(10000),
  });
  const data: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.message || 'Unable to authenticate PayPal merchant credentials.');
  }
  return String(data.access_token);
}

app.post('/api/payments/paypal/create-order', async (req, res) => {
  try {
    const authUser = await verifyFirebaseUserToken(req);
    if (!authUser.ok || !authUser.uid) {
      return res.status(authUser.status || 401).json({ error: authUser.error || 'Sign in required to create a PayPal subscription order.' });
    }
    const body = req.body || {};
    const buyerEmail = String(authUser.email || body.userEmail || '').trim();
    if (!isValidEmail(buyerEmail)) {
      return res.status(400).json({ error: 'Enter a valid billing email before continuing with PayPal.' });
    }

    const eff = getEffectivePayoutConfig();
    const { planTier, billingCycle, amountUsdEquivalent } = resolvePlanCharge(
      body.planTier,
      body.billingCycle
    );
    const paymentId = String(body.paymentId || cryptoSecureId('pay_usd_', 5)).slice(0, 80);
    const existing = runtimePaymentIntents.get(paymentId);
    if (existing && existing.userId !== authUser.uid) {
      return res.status(403).json({ error: 'Forbidden: payment session belongs to a different account.' });
    }
    const resolvedTier = existing?.planTier || planTier;
    const resolvedCycle = existing?.billingCycle || billingCycle;
    const resolvedUsd = existing?.amountUsdEquivalent || amountUsdEquivalent;
    const referenceCode = existing?.referenceCode || `LID-USD-${cryptoAlphaCode(6)}`;

    const accessToken = await generatePayPalAccessToken();
    const amountUsd = Number(resolvedUsd).toFixed(2);
    const purchaseUnit: Record<string, any> = {
      reference_id: referenceCode,
      description: formatServerPlanTitle(resolvedTier, resolvedCycle),
      amount: {
        currency_code: 'USD',
        value: amountUsd,
      },
    };

    const safeOrigin = resolvePayPalSafeOrigin(req);

    const ppResp = await fetch(`${getPayPalApiBase()}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [purchaseUnit],
        application_context: {
          brand_name: (eff.payeeName || 'Liddy').slice(0, 127),
          shipping_preference: 'NO_SHIPPING',
          user_action: 'PAY_NOW',
          ...(safeOrigin
            ? {
                return_url: `${safeOrigin}/?paypal=return`,
                cancel_url: `${safeOrigin}/?paypal=cancel`,
              }
            : {}),
        },
      }),
      signal: AbortSignal.timeout(12000),
    });
    const orderData: any = await ppResp.json().catch(() => ({}));
    if (!ppResp.ok || !orderData?.id) {
      const msg = sanitizePublicError(orderData?.details?.[0]?.description || orderData?.message, 'PayPal rejected order initialization.');
      recordFailure('error', 'Payments', 'POST /api/payments/paypal/create-order', ppResp.status || 502, msg);
      return res.status(ppResp.status >= 400 ? ppResp.status : 502).json({ error: msg });
    }

    const approveLink = Array.isArray(orderData.links)
      ? orderData.links.find((l: any) => l?.rel === 'approve' || l?.rel === 'payer-action')?.href
      : undefined;

    const intent: RuntimePaymentRecord & RuntimePaymentIntentExtra = {
      paymentId,
      clientSecret: existing?.clientSecret || `${paymentId}_pp`,
      payeeName: (eff.payeeName || 'Liddy Workspace Billing').trim(),
      payoutConfigured: true,
      paypalOrderId: String(orderData.id),
      userId: authUser.uid.slice(0, 128),
      userEmail: buyerEmail.slice(0, 254),
      userName: body.userName ? String(body.userName).slice(0, 120) : existing?.userName,
      planTier: resolvedTier as 'pro' | 'enterprise',
      billingCycle: resolvedCycle,
      region: 'INTL',
      currency: 'USD',
      amount: Number(amountUsd),
      amountUsdEquivalent: Number(amountUsd),
      paymentRail: 'PAYPAL',
      connector: `paypal_${eff.paypalEnvironment === 'live' ? 'live' : 'sandbox'}`,
      status: 'requires_action',
      referenceCode,
      createdAt: existing?.createdAt || new Date().toISOString(),
    };
    runtimePaymentIntents.set(paymentId, intent);
    runtimePaymentIntents.set(String(orderData.id), intent);

    res.json({
      ok: true,
      orderId: String(orderData.id),
      approveUrl: approveLink ? String(approveLink) : undefined,
      paymentId,
      amount: Number(amountUsd),
      currency: 'USD',
      environment: eff.paypalEnvironment === 'live' ? 'live' : 'sandbox',
    });
  } catch (err: any) {
    const safeErr = sanitizePublicError(err, 'Failed to create PayPal order.');
    recordFailure('error', 'Payments', 'POST /api/payments/paypal/create-order', 500, safeErr);
    res.status(500).json({ error: safeErr });
  }
});

app.post('/api/payments/paypal/capture-order', async (req, res) => {
  try {
    const authUser = await verifyFirebaseUserToken(req);
    if (!authUser.ok || !authUser.uid) {
      return res.status(authUser.status || 401).json({ error: authUser.error || 'Sign in required to verify PayPal capture.' });
    }
    const body = req.body || {};
    const paymentId = String(body.paymentId || '').trim();
    const orderId = String(body.orderId || '').trim();
    if (!orderId) {
      return res.status(400).json({ error: 'Missing PayPal order ID.' });
    }
    if (runtimeCapturedOrders.has(orderId)) {
      const prior = runtimePaymentsLedger.find((p) => p.referenceCode === orderId || p.paymentId === paymentId);
      if (prior) {
        if (prior.userId !== authUser.uid) {
          return res.status(403).json({ error: 'Forbidden: payment record belongs to another account.' });
        }
        return res.json({
          ok: true,
          payment: prior,
          entitlement: getVerifiedEntitlement(prior.userId, prior.userEmail),
        });
      }
      return res.status(409).json({ error: 'This PayPal order has already been captured.' });
    }

    const existing = runtimePaymentIntents.get(orderId) || runtimePaymentIntents.get(paymentId);
    if (!existing) {
      return res.status(404).json({ error: 'PayPal payment session expired or not found.' });
    }
    if (existing.userId !== authUser.uid) {
      return res.status(403).json({ error: 'Forbidden: PayPal session belongs to another account.' });
    }

    const buyerEmail = String(authUser.email || existing.userEmail || body.userEmail || '').trim();
    if (!isValidEmail(buyerEmail)) {
      return res.status(400).json({ error: 'A valid billing email is required.' });
    }

    const accessToken = await generatePayPalAccessToken();
    const capResp = await fetch(`${getPayPalApiBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });
    const capData: any = await capResp.json().catch(() => ({}));
    const captureNode = capData?.purchase_units?.[0]?.payments?.captures?.[0];
    const capturedAmount = Number(captureNode?.amount?.value || 0);
    const capturedCurrency = String(captureNode?.amount?.currency_code || '');

    if (
      !capResp.ok ||
      capData?.status !== 'COMPLETED' ||
      capturedCurrency !== 'USD' ||
      Math.abs(capturedAmount - Number(existing.amountUsdEquivalent || 0)) > 0.01
    ) {
      const issue = capData?.details?.[0]?.issue;
      const msg = sanitizePublicError(
        capData?.details?.[0]?.description || capData?.message,
        `PayPal payment capture status was "${capData?.status || 'incomplete'}".`
      );
      recordFailure('error', 'Payments', 'POST /api/payments/paypal/capture-order', capResp.status || 400, msg);
      return res.status(400).json({ error: msg, issue });
    }

    const eff = getEffectivePayoutConfig();
    const captureId = String(captureNode?.id || orderId);
    const payerEmail = capData?.payer?.email_address || buyerEmail;
    const confirmed: RuntimePaymentRecord = {
      paymentId: existing.paymentId,
      userId: authUser.uid.slice(0, 128),
      userEmail: buyerEmail.slice(0, 254),
      userName: body.userName ? String(body.userName).slice(0, 120) : existing.userName,
      planTier: existing.planTier,
      billingCycle: existing.billingCycle,
      region: 'INTL',
      currency: 'USD',
      amount: existing.amountUsdEquivalent,
      amountUsdEquivalent: existing.amountUsdEquivalent,
      paymentRail: 'PAYPAL',
      connector: `paypal_${eff.paypalEnvironment === 'live' ? 'live' : 'sandbox'}`,
      status: 'succeeded',
      referenceCode: captureId.slice(0, 120),
      createdAt: new Date().toISOString(),
    };

    runtimeCapturedOrders.add(orderId);
    runtimePaymentIntents.delete(existing.paymentId);
    runtimePaymentIntents.delete(orderId);
    runtimePaymentsLedger.unshift(confirmed);
    if (runtimePaymentsLedger.length > 250) {
      runtimePaymentsLedger.length = 250;
    }

    const entitlement = grantEntitlementForPayment(confirmed);

    runtimeAnalyticsEvents.unshift({
      id: `evt-pp-${Date.now()}`,
      eventType: 'pro_upgrade',
      featureWindow: 'pricing',
      userId: confirmed.userId,
      metadata: `${confirmed.planTier}/${confirmed.billingCycle}/USD/PAYPAL/${captureId}`,
      revenueImpactUsd: confirmed.amountUsdEquivalent,
      createdAt: confirmed.createdAt,
    });

    const receiptPayload = buildFormattedInvoiceEmailPayload({
      recipientEmail: confirmed.userEmail || '',
      buyerName: confirmed.userName || 'Liddy Member',
      referenceCode: confirmed.referenceCode,
      invoiceNumber: `INV-${confirmed.referenceCode}`,
      date: confirmed.createdAt.split('T')[0],
      items: [
        {
          description: formatServerPlanTitle(confirmed.planTier, confirmed.billingCycle),
          quantity: 1,
          unitPrice: confirmed.amount,
          total: confirmed.amount,
        },
      ],
      subtotal: confirmed.amount,
      taxTotal: 0,
      discountTotal: 0,
      grandTotal: confirmed.amount,
      currency: 'USD',
      paymentRail: 'PAYPAL',
      connector: confirmed.connector,
      senderName: eff.payeeName || 'Liddy Workspace Billing',
      notes: `Paid via PayPal (${payerEmail}) · Order ${orderId} · Capture ${captureId}.`,
    });

    const deliveryStatus = await dispatchPostPaymentConfirmations({
      payment: confirmed,
      recipientEmail: confirmed.userEmail || '',
      receiptPayload,
    });

    res.json({
      ok: true,
      payment: confirmed,
      entitlement,
      receiptEmail: receiptPayload,
      deliveryStatus,
    });
  } catch (err: any) {
    const safeErr = sanitizePublicError(err, 'Unable to capture PayPal payment.');
    recordFailure('error', 'Payments', 'POST /api/payments/paypal/capture-order', 500, safeErr);
    res.status(500).json({ error: safeErr });
  }
});

const PAYPAL_SUPPORTED_CURRENCIES = new Set([
  'USD',
  'EUR',
  'GBP',
  'AUD',
  'CAD',
  'SGD',
  'JPY',
  'CHF',
  'HKD',
  'NZD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'MXN',
  'BRL',
  'ILS',
  'MYR',
  'PHP',
  'THB',
  'TWD',
  'CZK',
  'HUF',
]);

const PAYPAL_ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'HUF', 'TWD']);

function resolvePayPalCurrencyCode(rawCurrencyOrSymbol: unknown): string {
  const raw = String(rawCurrencyOrSymbol || '').trim().toUpperCase();
  if (PAYPAL_SUPPORTED_CURRENCIES.has(raw)) return raw;
  if (raw === '$' || raw === 'US$') return 'USD';
  if (raw === '€' || raw === 'EUR') return 'EUR';
  if (raw === '£' || raw === 'GBP') return 'GBP';
  if (raw === '¥' || raw === 'JPY') return 'JPY';
  if (raw === 'A$' || raw === 'AUD') return 'AUD';
  if (raw === 'C$' || raw === 'CAD') return 'CAD';
  if (raw === 'S$' || raw === 'SGD') return 'SGD';
  if (raw === 'CHF') return 'CHF';
  return 'USD';
}

function formatPayPalAmount(amount: number, currencyCode: string): string {
  if (PAYPAL_ZERO_DECIMAL_CURRENCIES.has(currencyCode)) {
    return String(Math.round(amount));
  }
  return amount.toFixed(2);
}

app.post('/api/payments/paypal/create-invoice-order', async (req, res) => {
  try {
    const body = req.body || {};
    const invoiceId = String(body.invoiceId || '').trim().slice(0, 120);
    const invoiceNumber = String(body.invoiceNumber || invoiceId || 'INV').trim().slice(0, 80);
    const amountNum = Number(body.amount);
    if (!invoiceId || !Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 10_000_000) {
      return res.status(400).json({ error: 'Valid invoice ID and positive amount are required for PayPal checkout.' });
    }

    const eff = getEffectivePayoutConfig();
    const currencyCode = resolvePayPalCurrencyCode(body.currency);
    const formattedValue = formatPayPalAmount(amountNum, currencyCode);
    const clientName = String(body.clientName || 'Client').trim().slice(0, 80);
    const candidatePayee = String(body.payeeEmail || eff.paypalMerchantEmail || '').trim();
    const payeeEmail = isValidEmail(candidatePayee) ? candidatePayee : '';
    const existingOrderId = String(body.existingOrderId || '').trim();
    const forceFresh = Boolean(body.forceFresh);

    const accessToken = await generatePayPalAccessToken();
    const envName = eff.paypalEnvironment === 'live' ? 'live' : 'sandbox';
    const checkoutHost = envName === 'live' ? 'https://www.paypal.com/checkoutnow' : 'https://www.sandbox.paypal.com/checkoutnow';

    if (!forceFresh && existingOrderId && !runtimeCapturedOrders.has(existingOrderId)) {
      const storedExisting = runtimeInvoiceOrders.get(existingOrderId);
      if (storedExisting && storedExisting.currency === currencyCode && Math.abs(storedExisting.amount - Number(formattedValue)) <= 0.01) {
        try {
          const checkResp = await fetch(`${getPayPalApiBase()}/v2/checkout/orders/${encodeURIComponent(existingOrderId)}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(8000),
          });
          if (checkResp.ok) {
            const existingData: any = await checkResp.json().catch(() => null);
            const hasMerchantId = Boolean(existingData?.purchase_units?.[0]?.payee?.merchant_id);
            if (existingData?.status === 'CREATED' && hasMerchantId) {
              const reuseApprove =
                (Array.isArray(existingData.links)
                  ? existingData.links.find((l: any) => l?.rel === 'approve' || l?.rel === 'payer-action')?.href
                  : undefined) || `${checkoutHost}?token=${encodeURIComponent(existingOrderId)}`;
              return res.json({
                ok: true,
                orderId: existingOrderId,
                approveUrl: reuseApprove,
                invoiceId,
                invoiceNumber,
                amount: Number(formattedValue),
                currency: currencyCode,
                environment: envName,
              });
            }
          }
        } catch {}
      }
    }

    const purchaseUnit: Record<string, any> = {
      reference_id: `INV-${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || invoiceId.slice(0, 24)}`,
      description: `Invoice #${invoiceNumber} · ${clientName}`.slice(0, 127),
      amount: {
        currency_code: currencyCode,
        value: formattedValue,
      },
    };

    const safeOrigin = resolvePayPalSafeOrigin(req);
    const reqRegion = String(body.paymentRegion || '').trim().toUpperCase();
    const returnRegionPrefix =
      reqRegion === 'IN' && currencyCode === 'INR'
        ? '/in'
        : reqRegion === 'IN'
        ? '/in'
        : '/intl';
    const returnInvoicePath = `${returnRegionPrefix}/workspace/invoices`;

    const ppResp = await fetch(`${getPayPalApiBase()}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [purchaseUnit],
        application_context: {
          brand_name: (eff.payeeName || 'Liddy').slice(0, 127),
          shipping_preference: 'NO_SHIPPING',
          user_action: 'PAY_NOW',
          ...(safeOrigin
            ? {
                return_url: `${safeOrigin}${returnInvoicePath}?paypal=return&invoiceId=${encodeURIComponent(invoiceId)}`,
                cancel_url: `${safeOrigin}${returnInvoicePath}?paypal=cancel&invoiceId=${encodeURIComponent(invoiceId)}`,
              }
            : {}),
        },
      }),
      signal: AbortSignal.timeout(12000),
    });
    const orderData: any = await ppResp.json().catch(() => ({}));
    if (!ppResp.ok || !orderData?.id) {
      const msg = orderData?.details?.[0]?.description || orderData?.message || 'PayPal rejected invoice order creation.';
      recordFailure('error', 'Payments', 'POST /api/payments/paypal/create-invoice-order', ppResp.status || 502, msg);
      return res.status(ppResp.status >= 400 ? ppResp.status : 502).json({ error: msg });
    }

    const orderId = String(orderData.id);
    const approveUrl =
      (Array.isArray(orderData.links)
        ? orderData.links.find((l: any) => l?.rel === 'approve' || l?.rel === 'payer-action')?.href
        : undefined) || `${checkoutHost}?token=${encodeURIComponent(orderId)}`;

    runtimeInvoiceOrders.set(orderId, {
      orderId,
      invoiceId,
      invoiceNumber,
      amount: Number(formattedValue),
      currency: currencyCode,
      payeeEmail: payeeEmail || undefined,
      description: purchaseUnit.description,
      createdAt: new Date().toISOString(),
    });

    res.json({
      ok: true,
      orderId,
      approveUrl,
      invoiceId,
      invoiceNumber,
      amount: Number(formattedValue),
      currency: currencyCode,
      environment: envName,
    });
  } catch (err: any) {
    const safeErr = sanitizePublicError(err, 'Failed to start PayPal invoice checkout.');
    recordFailure('error', 'Payments', 'POST /api/payments/paypal/create-invoice-order', 500, safeErr);
    res.status(500).json({ error: safeErr });
  }
});

app.post('/api/payments/paypal/capture-invoice-order', async (req, res) => {
  try {
    const body = req.body || {};
    const orderId = String(body.orderId || '').trim();
    if (!orderId) {
      return res.status(400).json({ error: 'Missing PayPal order ID.' });
    }
    if (runtimeCapturedOrders.has(orderId)) {
      return res.status(409).json({ error: 'This invoice PayPal order has already been captured.' });
    }

    const accessToken = await generatePayPalAccessToken();
    let stored = runtimeInvoiceOrders.get(orderId);
    if (!stored) {
      // Fallback lookup against PayPal in case the server restarted while the buyer completed checkout
      const lookupResp = await fetch(`${getPayPalApiBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!lookupResp.ok) {
        return res.status(404).json({ error: 'Invoice PayPal session expired or was not found.' });
      }
      const orderInfo: any = await lookupResp.json().catch(() => null);
      const unit = orderInfo?.purchase_units?.[0];
      const val = Number(unit?.amount?.value || 0);
      const curr = String(unit?.amount?.currency_code || 'USD');
      if (!val || !orderInfo?.id) {
        return res.status(404).json({ error: 'Invoice PayPal order details were unavailable.' });
      }
      stored = {
        orderId,
        invoiceId: String(body.invoiceId || unit?.reference_id || orderId),
        invoiceNumber: String(body.invoiceNumber || unit?.reference_id || orderId),
        amount: val,
        currency: curr,
        description: String(unit?.description || ''),
        createdAt: new Date().toISOString(),
      };
    }

    const capResp = await fetch(`${getPayPalApiBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });
    const capData: any = await capResp.json().catch(() => ({}));
    const captureNode = capData?.purchase_units?.[0]?.payments?.captures?.[0];
    const capturedAmount = Number(captureNode?.amount?.value || 0);
    const capturedCurrency = String(captureNode?.amount?.currency_code || '');

    if (
      !capResp.ok ||
      capData?.status !== 'COMPLETED' ||
      capturedCurrency !== stored.currency ||
      Math.abs(capturedAmount - stored.amount) > 0.05
    ) {
      const issue = capData?.details?.[0]?.issue;
      const msg =
        capData?.details?.[0]?.description ||
        capData?.message ||
        `PayPal capture returned status "${capData?.status || 'incomplete'}".`;
      recordFailure('error', 'Payments', 'POST /api/payments/paypal/capture-invoice-order', capResp.status || 400, msg);
      return res.status(400).json({ error: msg, issue });
    }

    const captureId = String(captureNode?.id || orderId);
    const payerEmail = String(capData?.payer?.email_address || '');
    runtimeCapturedOrders.add(orderId);
    runtimeInvoiceOrders.delete(orderId);

    let resolvedInvoiceUserId = 'guest';
    const invAuthHeader = String(req.headers.authorization || '');
    if (invAuthHeader.startsWith('Bearer ')) {
      const verifiedInvUser = await verifyFirebaseUserToken(req);
      if (verifiedInvUser.ok && verifiedInvUser.uid) {
        resolvedInvoiceUserId = verifiedInvUser.uid.slice(0, 128);
      }
    }

    runtimeAnalyticsEvents.unshift({
      id: `evt-inv-pp-${Date.now()}`,
      eventType: 'invoice_settled_paypal',
      featureWindow: 'invoices',
      userId: resolvedInvoiceUserId,
      metadata: `${stored.invoiceNumber}/${stored.currency}/${capturedAmount}/${captureId}`,
      revenueImpactUsd: stored.currency === 'USD' ? capturedAmount : undefined,
      createdAt: new Date().toISOString(),
    });

    res.json({
      ok: true,
      orderId,
      captureId,
      invoiceId: stored.invoiceId,
      invoiceNumber: stored.invoiceNumber,
      payerEmail,
      amount: capturedAmount,
      currency: capturedCurrency,
      status: 'COMPLETED',
    });
  } catch (err: any) {
    const safeErr = sanitizePublicError(err, 'Unable to capture PayPal invoice payment.');
    recordFailure('error', 'Payments', 'POST /api/payments/paypal/capture-invoice-order', 500, safeErr);
    res.status(500).json({ error: safeErr });
  }
});

app.post('/api/payments/receipt-email', async (req, res) => {
  const authUser = await verifyFirebaseUserToken(req);
  if (!authUser.ok) {
    return res.status(authUser.status || 401).json({ error: authUser.error || 'Authentication required.' });
  }
  try {
    const body = req.body || {};
    const recipientEmail = String(body.recipientEmail || '').trim();
    if (!recipientEmail || !recipientEmail.includes('@')) {
      return res.status(400).json({ error: 'A valid recipient email address is required.' });
    }
    const payload = buildFormattedInvoiceEmailPayload({
      recipientEmail,
      buyerName: String(body.buyerName || 'Customer'),
      referenceCode: String(body.referenceCode || `REF-${Date.now()}`),
      invoiceNumber: String(body.invoiceNumber || `INV-${Date.now()}`),
      date: String(body.date || new Date().toISOString().split('T')[0]),
      items: Array.isArray(body.items) ? body.items : [],
      subtotal: Number(body.subtotal) || Number(body.grandTotal) || 0,
      taxTotal: Number(body.taxTotal) || 0,
      discountTotal: Number(body.discountTotal) || 0,
      grandTotal: Number(body.grandTotal) || 0,
      currency: String(body.currency || 'USD'),
      paymentRail: String(body.paymentRail || 'DIGITAL'),
      connector: String(body.connector || 'Liddy Billing'),
      senderName: body.senderName ? String(body.senderName) : undefined,
      senderTaxId: body.senderTaxId ? String(body.senderTaxId) : undefined,
      clientTaxId: body.clientTaxId ? String(body.clientTaxId) : undefined,
      notes: body.notes ? String(body.notes) : undefined,
    });
    res.json({ ok: true, ...payload });
  } catch (err: any) {
    res.status(500).json({ error: sanitizePublicError(err, 'Failed to build invoice email payload') });
  }
});

app.get('/api/payments/history', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  res.json({ payments: runtimePaymentsLedger });
});

app.get('/api/payments/my-history', async (req, res) => {
  const verified = await verifyFirebaseUserToken(req);
  if (!verified.ok || !verified.uid) {
    return res.status(verified.status || 401).json({ error: verified.error || 'Authentication required.' });
  }
  const ownPayments = runtimePaymentsLedger.filter(
    (p) =>
      p.userId === verified.uid ||
      (verified.email && p.userEmail && p.userEmail.toLowerCase() === verified.email.toLowerCase())
  );
  res.json({ payments: ownPayments });
});

app.get('/api/billing/entitlement', async (req, res) => {
  const verified = await verifyFirebaseUserToken(req);
  if (!verified.ok || !verified.uid) {
    return res.status(verified.status || 401).json({ error: verified.error || 'Authentication required.' });
  }
  const ent = getVerifiedEntitlement(verified.uid, verified.email);
  if (ent) {
    return res.json({
      planTier: ent.planTier,
      billingCycle: ent.billingCycle,
      adFree: ent.adFree,
      planExpiresAt: ent.planExpiresAt,
      grantedAt: ent.grantedAt,
      paymentId: ent.paymentId,
    });
  }
  res.json({
    planTier: 'free',
    billingCycle: null,
    adFree: false,
    planExpiresAt: null,
  });
});

// Dedicated Mind Map AI Generator (/api/gemini/vision-mindmap)
app.post('/api/gemini/vision-mindmap', async (req, res) => {
  const topic = String(req.body?.topic || '').trim();
  if (!topic) {
    return res.status(400).json({ error: 'Enter a topic or idea to map.' });
  }

  const fallbackNodes = {
    title: topic.slice(0, 72),
    nodes: [
      { id: 'n-root', label: topic.slice(0, 44), x: 350, y: 185, color: 'indigo', shape: 'hub', metricTag: 'Core Goal', parentId: null, notes: 'Central focus & shared outcome' },
      { id: 'n-1', label: 'Key Problem & Need', x: 70, y: 55, color: 'sky', shape: 'insight', metricTag: 'Discovery', parentId: 'n-root', notes: 'What everyday friction this solves' },
      { id: 'n-2', label: 'Budget & Numbers', x: 640, y: 55, color: 'emerald', shape: 'metric', metricTag: 'Key Metric', parentId: 'n-root', notes: 'Target savings, costs & return' },
      { id: 'n-3', label: 'Step 1: First Milestone', x: 70, y: 315, color: 'amber', shape: 'step', metricTag: 'Phase 1', parentId: 'n-root', notes: 'Immediate action for this week' },
      { id: 'n-4', label: 'Step 2: Launch & Review', x: 640, y: 315, color: 'rose', shape: 'action', metricTag: 'Next Step', parentId: 'n-root', notes: 'Share results and refine plan' },
    ],
  };

  if (shouldSkipGeminiCall()) {
    return res.json(fallbackNodes);
  }

  try {
    const ai = getAiClient();
    const response = await generateWithHydrogenFailover(ai, {
      contents: `You are a Principal Strategy Architect. Generate a rich, executive-grade visual mind map for: "${topic}".
NEVER output asterisks (*), double asterisks (**), markdown hashtags (#), or product brand watermarks.
Return raw JSON only with keys:
- "title": crisp 4-7 word executive board title
- "nodes": array of 7 high-signal nodes covering distinct strategic pillars (Goal Hub, Financial Impact/KPI, Root Drivers, Risks & Mitigations, Quick Win 30-Day Milestone, Core Execution Phase, Success Target).
  First node MUST have id "n-root", parentId null, shape "hub", x: 360, y: 195.
  Other 6 nodes connect logically to "n-root" or a parent pillar, arranged cleanly around the canvas (x: 40..680, y: 36..355) with at least 185px spacing so cards never overlap.
  Each node has: { id, label (max 36 chars, specific & concrete), notes (max 110 chars, actionable insight or concrete metric), x, y, color ("indigo"|"sky"|"emerald"|"amber"|"rose"|"neutral"), shape ("hub"|"step"|"insight"|"metric"|"action"), metricTag (concise quantified tag like "+18% ROI", "30 Days", "Priority 1"), parentId }.`,
      config: {
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const raw = response.text?.trim() || '';
    if (raw) {
      const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed?.nodes) && parsed.nodes.length > 0) {
        return res.json({
          title: sanitizeCleanLine(parsed.title || topic).slice(0, 72) || topic.slice(0, 72),
          nodes: parsed.nodes.map((n: any) => ({
            ...n,
            label: sanitizeCleanLine(n?.label || 'Focus Node').slice(0, 44),
            notes: n?.notes ? sanitizeCleanLine(n.notes).slice(0, 120) : '',
            metricTag: n?.metricTag ? sanitizeCleanLine(n.metricTag).slice(0, 22) : undefined,
          })),
        });
      }
    }
    res.json(fallbackNodes);
  } catch (err: any) {
    markQuotaExhausted(err);
    res.json(fallbackNodes);
  }
});

// Dedicated Visual Slide Deck AI Generator (/api/gemini/vision-slides)
const VALID_SLIDE_THEMES = new Set(['ivory', 'midnight', 'emerald', 'cobalt', 'ledger', 'navy', 'charcoal', 'growth']);
const VALID_FONT_STYLES = new Set(['swiss_sans', 'editorial_serif', 'mono_quant', 'executive_geometric']);
const VALID_CONTENT_STYLES = new Set(['short', 'brief', 'medium', 'detailed']);
const VALID_GRAPHICS_STYLES = new Set(['charts', 'diagrams', 'cards', 'roadmap', 'minimal']);
const VALID_SLIDE_LAYOUTS = ['cover', 'metrics', 'two-col', 'roadmap'] as const;

function buildFinancialFallbackSlide(
  index: number,
  total: number,
  topic: string,
  opts: {
    theme: string;
    fontStyle: string;
    contentStyle: string;
    graphicsStyle: string;
    audience: string;
  }
) {
  const layout = index === 0 ? 'cover' : VALID_SLIDE_LAYOUTS[(index % 3) + 1];
  const shortTopic = topic.slice(0, 52);
  const bulletCount = opts.contentStyle === 'short' ? 2 : opts.contentStyle === 'detailed' ? 4 : 3;

  const catalog = [
    {
      title: shortTopic,
      subtitle: `${opts.audience} · Financial Brief & Executive Outlook`,
      metricHighlight: 'FY Outlook',
      bullets: [
        'Primary financial objective, capital efficiency target & horizon',
        'Key revenue drivers, expense discipline and reserve buffer ratios',
        'Decision checkpoints aligned for stakeholder approval',
        'Risk-adjusted upside scenarios with monthly variance tracking',
      ],
      chartBars: [
        { label: 'Q1', value: 42 },
        { label: 'Q2', value: 58 },
        { label: 'Q3', value: 74 },
        { label: 'Q4', value: 92 },
      ],
    },
    {
      title: 'Core Revenue & Cashflow KPIs',
      subtitle: 'Operating performance & unit economics benchmark',
      metricHighlight: '+28% YoY',
      bullets: [
        'Net operating cashflow margin expanded by +420 bps YoY',
        'Recurring revenue share crossed 72% with stable collection velocity',
        'Working capital runway maintained at 14+ months coverage',
        'Customer acquisition payback reduced below 6.5 billing cycles',
      ],
      chartBars: [
        { label: 'Rev', value: 86 },
        { label: 'Gross', value: 68 },
        { label: 'OpEx', value: 44 },
        { label: 'FCF', value: 56 },
      ],
    },
    {
      title: 'Cost Structure & Margin Allocation',
      subtitle: 'Disciplined capital deployment across core pillars',
      metricHighlight: '74% Gross',
      bullets: [
        'Direct COGS & infrastructure optimized at 26% of gross receipts',
        'Growth & customer acquisition capped inside a 3.8x LTV/CAC guardrail',
        'Tax & contingency reserve set aside automatically each cycle',
        'Fixed overhead kept lean with zero-based quarterly budget audits',
      ],
      chartBars: [
        { label: 'Core', value: 74 },
        { label: 'Growth', value: 48 },
        { label: 'Reserve', value: 32 },
        { label: 'Tax', value: 22 },
      ],
    },
    {
      title: '90-Day Capital Allocation Roadmap',
      subtitle: 'Phased execution milestones & treasury checkpoints',
      metricHighlight: '3 Phases',
      bullets: [
        'Phase 1: Lock quarterly budget ceilings & sweep surplus into T-bills',
        'Phase 2: Reprice high-margin tiers & automate receivables follow-ups',
        'Phase 3: Rebalance portfolio exposure & review Q4 dividend targets',
        'Audit monthly ledger variance against conservative base case',
      ],
      chartBars: [
        { label: 'P1', value: 35 },
        { label: 'P2', value: 65 },
        { label: 'P3', value: 95 },
      ],
    },
    {
      title: 'Scenario Stress Test & Downside Guardrails',
      subtitle: 'Sensitivity analysis across base, bull & conservative cases',
      metricHighlight: '14 Mo Runway',
      bullets: [
        'Base case sustains 22% EBITDA margin at current run-rate',
        'Conservative -15% demand stress preserves positive net cashflow',
        'Upside acceleration funds expansion strictly from operating surplus',
        'Automated trigger halts discretionary spend if reserve dips < 6 mo',
      ],
      chartBars: [
        { label: 'Bear', value: 45 },
        { label: 'Base', value: 72 },
        { label: 'Bull', value: 96 },
      ],
    },
    {
      title: 'Portfolio & Treasury Yield Mix',
      subtitle: 'Balanced liquidity, equities & fixed-income weighting',
      metricHighlight: '11.4% IRR',
      bullets: [
        'Core index & dividend equities form 55% long-horizon anchor',
        'Sovereign bonds & liquid treasury funds hold 30% shock buffer',
        'Tactical cash reserve retains 15% dry powder for dips',
        'Quarterly rebalance enforces strict +/- 5% drift bands',
      ],
      chartBars: [
        { label: 'Equity', value: 55 },
        { label: 'Bonds', value: 30 },
        { label: 'Cash', value: 15 },
      ],
    },
  ];

  const tpl = catalog[index % catalog.length];
  const suffixTitle =
    index >= catalog.length ? `${tpl.title} — Part ${index + 1}` : tpl.title;
  const trimmedBullets = tpl.bullets.slice(0, bulletCount).map((b) =>
    opts.contentStyle === 'short' ? b.split(',')[0].slice(0, 56) : b
  );

  return {
    id: `s-${index + 1}`,
    title: index === 0 ? shortTopic : suffixTitle,
    subtitle: index === 0 ? `${opts.audience} · ${total}-Slide Financial Deck` : tpl.subtitle,
    bullets: trimmedBullets,
    layout,
    theme: opts.theme,
    fontStyle: opts.fontStyle,
    contentStyle: opts.contentStyle,
    graphicsStyle: opts.graphicsStyle,
    metricHighlight: tpl.metricHighlight,
    chartBars: tpl.chartBars,
  };
}

app.post('/api/gemini/vision-slides', async (req, res) => {
  const topic = String(req.body?.topic || '').trim();
  if (!topic) {
    return res.status(400).json({ error: 'Enter a financial topic to build slides.' });
  }

  const parsedCount = Number(req.body?.slideCount);
  const slideCount = Number.isFinite(parsedCount) ? Math.min(15, Math.max(4, Math.round(parsedCount))) : 6;
  const theme = VALID_SLIDE_THEMES.has(req.body?.theme) ? String(req.body.theme) : 'ivory';
  const fontStyle = VALID_FONT_STYLES.has(req.body?.fontStyle) ? String(req.body.fontStyle) : 'swiss_sans';
  const contentStyle = VALID_CONTENT_STYLES.has(req.body?.contentStyle) ? String(req.body.contentStyle) : 'medium';
  const graphicsStyle = VALID_GRAPHICS_STYLES.has(req.body?.graphicsStyle) ? String(req.body.graphicsStyle) : 'charts';
  const audience = String(req.body?.audience || 'Executive & Financial Review').trim().slice(0, 60);

  const normalizeSingleSlide = (candidate: any, i: number) => {
    const fallback = buildFinancialFallbackSlide(i, slideCount, topic, {
      theme,
      fontStyle,
      contentStyle,
      graphicsStyle,
      audience,
    });

    if (candidate && typeof candidate === 'object') {
      const bulletsRaw = Array.isArray(candidate.bullets)
        ? candidate.bullets.map((b: any) => sanitizeCleanLine(b)).filter(Boolean)
        : [];
      const targetCount = contentStyle === 'short' ? 2 : contentStyle === 'detailed' ? 4 : 3;
      const normalizedBullets =
        bulletsRaw.length > 0 ? bulletsRaw.slice(0, targetCount) : fallback.bullets;
      const bars = Array.isArray(candidate.chartBars)
        ? candidate.chartBars
            .slice(0, 5)
            .map((b: any) => ({
              label: (sanitizeCleanLine(b?.label) || 'M').slice(0, 10),
              value: Math.max(5, Math.min(100, Number(b?.value) || 50)),
            }))
        : fallback.chartBars;
      return {
        id: `s-${i + 1}`,
        title: (sanitizeCleanLine(candidate.title) || fallback.title).slice(0, 68),
        subtitle: (sanitizeCleanLine(candidate.subtitle) || fallback.subtitle).slice(0, 96),
        bullets: normalizedBullets,
        layout: VALID_SLIDE_LAYOUTS.includes(candidate.layout) ? candidate.layout : fallback.layout,
        theme,
        fontStyle,
        contentStyle,
        graphicsStyle,
        metricHighlight: candidate.metricHighlight ? sanitizeCleanLine(candidate.metricHighlight).slice(0, 28) : fallback.metricHighlight,
        chartBars: bars,
      };
    }
    return fallback;
  };

  const normalizeSlideDeck = (rawTitle: string | undefined, rawSlides: any[]) => {
    const cleanSlides: any[] = [];
    for (let i = 0; i < slideCount; i++) {
      const candidate = Array.isArray(rawSlides) ? rawSlides[i] : null;
      cleanSlides.push(normalizeSingleSlide(candidate, i));
    }

    return {
      title: (sanitizeCleanLine(rawTitle) || topic).slice(0, 76),
      slides: cleanSlides,
    };
  };

  const fallbackDeck = normalizeSlideDeck(topic, []);
  const wantsStream =
    Boolean(req.body?.stream) || String(req.headers.accept || '').includes('text/event-stream');

  const densityInstruction =
    contentStyle === 'short'
      ? 'Keep each slide ultra-minimal: strictly 2 punchy bullets of max 8 words each.'
      : contentStyle === 'brief'
      ? 'Keep text concise: strictly 2-3 tight executive points under 12 words each.'
      : contentStyle === 'detailed'
      ? 'Provide rich analytical depth: strictly 4 data-backed bullets (15-22 words each) with realistic metrics.'
      : 'Keep balanced clarity: 3 concrete bullets (10-15 words each).';

  const slidesPrompt = `You are a Principal Financial Strategy Partner crafting a boardroom-ready, McKinsey/Swiss-editorial ${slideCount}-slide presentation deck about: "${topic}".
Target Audience: "${audience}".
Graphics Preference: "${graphicsStyle}".
Content Density Rule: ${densityInstruction}

NARRATIVE ARC & QUALITY BAR:
1. Build a crisp executive arc: Slide 1 = Executive Cover & Thesis; middle slides = Quantified KPI Snapshot, Cost/Revenue Driver Breakdown, Comparative Benchmarks, Risk & Margin Levers; final slide = Prioritized 90-Day Action Roadmap & Decision Ask.
2. Every slide title must state an insight or takeaway (never generic filler like "Slide 2" or "Overview").
3. Include realistic, internally consistent financial figures, percentages, and timelines tailored to "${topic}".
4. You MUST return an array of EXACTLY ${slideCount} slide objects in "slides" (no more, no fewer than ${slideCount}).
5. NEVER output asterisks (*), double asterisks (**), markdown hashtags (#), or self-referential product watermarks/names in any field. Write crisp plain sentences only.

Return raw JSON only with keys:
- "title": crisp executive presentation title
- "slides": array of EXACTLY ${slideCount} slides with varied layouts ("cover", "metrics", "two-col", "roadmap").
  Each slide object MUST contain:
  {
    id: "s-1", "s-2", ..., "s-${slideCount}",
    title: string (max 60 chars, insight-led headline),
    subtitle: string (max 88 chars, executive takeaway),
    bullets: string[],
    layout: "cover" | "metrics" | "two-col" | "roadmap",
    metricHighlight: string (quantified KPI like "$142K MRR", "+28% Margin", "18 Mo Runway"),
    chartBars: array of 4 objects { label: short 2-8 char label like "Q1" or "Ops", value: integer 15..100 }
  }.`;

  if (wantsStream) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeSse = (payload: any) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    if (shouldSkipGeminiCall()) {
      writeSse({ type: 'title', title: fallbackDeck.title });
      fallbackDeck.slides.forEach((slide, idx) => writeSse({ type: 'slide', index: idx, slide }));
      writeSse({ type: 'done', deck: fallbackDeck });
      return res.end();
    }

    try {
      const ai = getAiClient();
      const stream = await generateStreamWithHydrogenFailover(ai, {
        contents: slidesPrompt,
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
        timeoutMs: 14000,
      });

      let fullRaw = '';
      let emittedTitle = false;
      let resolvedTitle = fallbackDeck.title;
      const streamedSlides: any[] = [];
      let slidesArrayStart = -1;
      let scanPos = 0;
      let braceDepth = 0;
      let currentObjStart = -1;
      let inString = false;
      let escaped = false;

      for await (const chunk of stream) {
        const piece = chunk?.text || '';
        if (!piece) continue;
        fullRaw += piece;

        if (!emittedTitle) {
          const titleKeyIdx = fullRaw.indexOf('"title"');
          if (titleKeyIdx !== -1) {
            const colonIdx = fullRaw.indexOf(':', titleKeyIdx + 7);
            const openQuoteIdx = colonIdx !== -1 ? fullRaw.indexOf('"', colonIdx + 1) : -1;
            if (openQuoteIdx !== -1) {
              let endQuoteIdx = -1;
              let esc = false;
              const maxEnd = Math.min(fullRaw.length, openQuoteIdx + 240);
              for (let k = openQuoteIdx + 1; k < maxEnd; k++) {
                const ch = fullRaw[k];
                if (esc) {
                  esc = false;
                  continue;
                }
                if (ch === '\\') {
                  esc = true;
                  continue;
                }
                if (ch === '"') {
                  endQuoteIdx = k;
                  break;
                }
              }
              if (endQuoteIdx !== -1) {
                try {
                  const decodedTitle = sanitizeCleanLine(JSON.parse(fullRaw.slice(openQuoteIdx, endQuoteIdx + 1))).slice(0, 76);
                  if (decodedTitle) {
                    resolvedTitle = decodedTitle;
                    emittedTitle = true;
                    writeSse({ type: 'title', title: resolvedTitle });
                  }
                } catch {}
              }
            }
          }
        }

        if (slidesArrayStart === -1) {
          const arrIdx = fullRaw.search(/"slides"\s*:\s*\[/);
          if (arrIdx !== -1) {
            const bracketIdx = fullRaw.indexOf('[', arrIdx);
            if (bracketIdx !== -1) {
              slidesArrayStart = bracketIdx + 1;
              scanPos = slidesArrayStart;
            }
          }
        }

        if (slidesArrayStart !== -1) {
          while (scanPos < fullRaw.length && streamedSlides.length < slideCount) {
            const ch = fullRaw[scanPos];
            if (escaped) {
              escaped = false;
              scanPos++;
              continue;
            }
            if (ch === '\\' && inString) {
              escaped = true;
              scanPos++;
              continue;
            }
            if (ch === '"') {
              inString = !inString;
              scanPos++;
              continue;
            }
            if (!inString) {
              if (ch === '{') {
                if (braceDepth === 0) currentObjStart = scanPos;
                braceDepth++;
              } else if (ch === '}') {
                if (braceDepth > 0) {
                  braceDepth--;
                  if (braceDepth === 0 && currentObjStart !== -1) {
                    const objStr = fullRaw.slice(currentObjStart, scanPos + 1);
                    currentObjStart = -1;
                    try {
                      const rawSlideObj = JSON.parse(objStr);
                      const idx = streamedSlides.length;
                      const normalized = normalizeSingleSlide(rawSlideObj, idx);
                      streamedSlides.push(normalized);
                      writeSse({ type: 'slide', index: idx, slide: normalized });
                    } catch {}
                  }
                }
              } else if (ch === ']' && braceDepth === 0) {
                break;
              }
            }
            scanPos++;
          }
        }
      }

      if (streamedSlides.length < slideCount) {
        try {
          const clean = fullRaw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
          const parsed = JSON.parse(clean);
          const fullDeck = normalizeSlideDeck(parsed?.title || resolvedTitle, parsed?.slides || streamedSlides);
          for (let i = streamedSlides.length; i < fullDeck.slides.length; i++) {
            writeSse({ type: 'slide', index: i, slide: fullDeck.slides[i] });
          }
          writeSse({ type: 'done', deck: fullDeck });
          return res.end();
        } catch {}
      }

      const finalDeck = normalizeSlideDeck(resolvedTitle, streamedSlides);
      for (let i = streamedSlides.length; i < finalDeck.slides.length; i++) {
        writeSse({ type: 'slide', index: i, slide: finalDeck.slides[i] });
      }
      writeSse({ type: 'done', deck: finalDeck });
      return res.end();
    } catch (err: any) {
      markQuotaExhausted(err);
      writeSse({ type: 'title', title: fallbackDeck.title });
      fallbackDeck.slides.forEach((slide, idx) => writeSse({ type: 'slide', index: idx, slide }));
      writeSse({ type: 'done', deck: fallbackDeck });
      return res.end();
    }
  }

  if (shouldSkipGeminiCall()) {
    return res.json(fallbackDeck);
  }

  try {
    const ai = getAiClient();
    const response = await generateWithHydrogenFailover(ai, {
      contents: slidesPrompt,
      config: {
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
      timeoutMs: 12000,
    });

    const raw = response.text?.trim() || '';
    if (raw) {
      const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed?.slides) && parsed.slides.length > 0) {
        return res.json(normalizeSlideDeck(parsed.title, parsed.slides));
      }
    }
    res.json(fallbackDeck);
  } catch (err: any) {
    markQuotaExhausted(err);
    res.json(fallbackDeck);
  }
});

// ==========================================
// 1. CHAT & MULTIMODAL FINANCE AGENT
// ==========================================
const FINANCIAL_AGENT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'activate_financial_skill',
    description:
      'Activate a specialized financial analysis or bookkeeping skill before performing complex audits, data cleansing, tax checks, or portfolio valuations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        skillName: {
          type: Type.STRING,
          description:
            'Financial skill to activate: cashflow_forensic, ledger_cleansing, tax_optimization, portfolio_rebalance, or invoice_reconciliation.',
        },
      },
      required: ['skillName'],
    },
  },
  {
    name: 'analyze_ledger_and_cashflow',
    description:
      'Analyze user transactions, income, spending categories, recurring expenses, and anomalies directly from the financial snapshot.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        categoryFilter: {
          type: Type.STRING,
          description: 'Optional category name to filter by.',
        },
        merchantFilter: {
          type: Type.STRING,
          description: 'Optional merchant substring to filter by.',
        },
      },
    },
  },
  {
    name: 'cleanse_ledger_data',
    description:
      'Automatically cleanse transaction data: remove duplicate entries, normalize merchant casing/prefixes, standardize generic categories, and prune invalid zero/negative amounts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        removeDuplicates: {
          type: Type.BOOLEAN,
          description: 'Remove duplicate transactions having the same date, normalized merchant, and amount.',
        },
        normalizeMerchants: {
          type: Type.BOOLEAN,
          description: 'Clean noisy payment prefixes (UPI/, POS/, card codes) and fix merchant capitalization.',
        },
        standardizeCategories: {
          type: Type.BOOLEAN,
          description: 'Assign clean standard financial categories to uncategorized or General items based on merchant.',
        },
        removeInvalidAmounts: {
          type: Type.BOOLEAN,
          description: 'Remove corrupted transactions with zero or negative amounts.',
        },
      },
    },
  },
  {
    name: 'add_or_update_transactions',
    description:
      'Add new financial transactions or update existing ones (merchant, amount, category, date, recurring status, or notes).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        additions: {
          type: Type.ARRAY,
          description: 'New transactions to record.',
          items: {
            type: Type.OBJECT,
            properties: {
              merchant: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              category: { type: Type.STRING },
              date: { type: Type.STRING, description: 'YYYY-MM-DD' },
              isRecurring: { type: Type.BOOLEAN },
              paymentMethod: { type: Type.STRING, description: 'UPI, CARD, CASH, SCAN_RECEIPT, or INVOICE' },
              notes: { type: Type.STRING },
            },
            required: ['merchant', 'amount', 'category'],
          },
        },
        updates: {
          type: Type.ARRAY,
          description: 'Updates to apply to existing transaction IDs.',
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              merchant: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              category: { type: Type.STRING },
              date: { type: Type.STRING },
              isRecurring: { type: Type.BOOLEAN },
              notes: { type: Type.STRING },
            },
            required: ['id'],
          },
        },
      },
    },
  },
  {
    name: 'delete_transactions',
    description: 'Delete specific financial transactions by their exact transaction IDs.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        transactionIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Array of transaction IDs to remove from the ledger.',
        },
      },
      required: ['transactionIds'],
    },
  },
  {
    name: 'audit_invoices_and_receivables',
    description:
      'Inspect client invoices, paid vs unpaid receivables, tax totals, and optionally mark specific invoices as paid.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        markPaidInvoiceIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional list of invoice IDs to mark as settled/paid automatically.',
        },
        paymentMethod: {
          type: Type.STRING,
          description: 'Payment rail when marking paid: UPI, CARD, CASH, or INVOICE.',
        },
      },
    },
  },
  {
    name: 'analyze_financial_ratios_and_portfolio',
    description:
      'Compute quantitative financial ratios, burn rate, portfolio gain/loss, concentration risk, and liquidity metrics.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        monthlyIncomeAssumption: {
          type: Type.NUMBER,
          description: 'Optional estimated monthly income if not present in transactions.',
        },
      },
    },
  },
  {
    name: 'generate_visual_dashboard',
    description:
      'Render one or more interactive visual charts (bar, pie, or area) inside the chat response from extracted bill PDFs, CSVs, or workspace ledger numbers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        charts: {
          type: Type.ARRAY,
          description: 'Up to 3 visual charts to display inside the response.',
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              chartType: { type: Type.STRING, description: 'bar | pie | area' },
              valuePrefix: { type: Type.STRING, description: 'Currency symbol or blank for counts' },
              data: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    value: { type: Type.NUMBER },
                    secondaryValue: { type: Type.NUMBER },
                  },
                  required: ['name', 'value'],
                },
              },
            },
            required: ['title', 'chartType', 'data'],
          },
        },
      },
      required: ['charts'],
    },
  },
  {
    name: 'export_csv_dashboard',
    description:
      'Generate a structured downloadable CSV dashboard file containing extracted bill line items, financial metrics, or ledger breakdown rows.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING, description: 'File name ending in .csv' },
        title: { type: Type.STRING },
        headers: { type: Type.ARRAY, items: { type: Type.STRING } },
        rows: {
          type: Type.ARRAY,
          items: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
      required: ['filename', 'title', 'headers', 'rows'],
    },
  },
  {
    name: 'export_pdf_report',
    description:
      'Compile a high-craft executive financial report (exportable as PDF, DOCX, Markdown, XLSX, CSV, JSON, or Interactive HTML) with KPI summary cards + context deltas, executive summary callouts, prioritized action bullets, and structured breakdown tables.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING, description: 'Clean file name slug (e.g. q3-financial-brief.pdf)' },
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        requestedFormat: {
          type: Type.STRING,
          description: 'Optional exact download format requested by user: pdf | docx | md | xlsx | csv | json | html',
        },
        kpis: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              value: { type: Type.STRING },
              delta: { type: Type.STRING, description: 'Short directional benchmark or context e.g. +12% MoM or 34% of spend' },
            },
            required: ['label', 'value'],
          },
        },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              summary: { type: Type.STRING, description: 'Concise 1-2 sentence executive takeaway for this section' },
              bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['heading', 'bullets'],
          },
        },
        table: {
          type: Type.OBJECT,
          properties: {
            headers: { type: Type.ARRAY, items: { type: Type.STRING } },
            rows: {
              type: Type.ARRAY,
              items: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      },
      required: ['filename', 'title', 'kpis', 'sections'],
    },
  },
];

function inferCleanCategory(merchant: string, currentCategory: string): string {
  const rawCat = String(currentCategory || '').trim();
  const m = String(merchant || '').toLowerCase();
  if (rawCat && !['general', 'other', 'misc', 'uncategorized', 'unknown'].includes(rawCat.toLowerCase())) {
    return rawCat;
  }
  if (/uber|ola|lyft|rapido|metro|fuel|shell|bpcl|hpcl|indigo|airlines|irctc/.test(m)) return 'Transport';
  if (/swiggy|zomato|starbucks|cafe|coffee|restaurant|mcdonald|dominos|blinkit|zepto|instamart|grocery|bigbasket/.test(m)) {
    return /blinkit|zepto|instamart|grocery|bigbasket/.test(m) ? 'Groceries' : 'Dining & Coffee';
  }
  if (/aws|google cloud|azure|openai|vercel|github|figma|notion|adobe|slack|zoom|microsoft|apple/.test(m)) {
    return 'Software & Subscriptions';
  }
  if (/netflix|spotify|prime|hotstar|cinema|pvr|bookmyshow/.test(m)) return 'Entertainment';
  if (/pharmacy|apollo|medplus|hospital|clinic|health|1mg|pharmeasy/.test(m)) return 'Healthcare';
  if (/electricity|bescom|water|jio|airtel|act|broadband|wifi|gas|rent|maintenance/.test(m)) return 'Utilities & Bills';
  if (/salary|payroll|dividend|interest|refund|cashback|client|stripe|razorpay|retainer|invoice/.test(m)) {
    return 'Income & Receivables';
  }
  if (/amazon|flipkart|myntra|ikea|decathlon|retail/.test(m)) return 'Shopping';
  return rawCat || 'Operating Expenses';
}

function normalizeMerchantLabel(merchant: string): string {
  let clean = String(merchant || '')
    .replace(/^(upi|pos|neft|imps|rtgs|ach|bil|txn|trf)[/:*\-\s]+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) clean = 'Recorded Merchant';
  return clean
    .split(' ')
    .map((word) => (word.length <= 2 ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()))
    .join(' ');
}

function isIncomeLikeTransaction(tx: any): boolean {
  const cat = String(tx?.category || '').toLowerCase();
  const merch = String(tx?.merchant || '').toLowerCase();
  const method = String(tx?.paymentMethod || '').toUpperCase();
  return (
    method === 'INVOICE' ||
    cat.includes('income') ||
    cat.includes('salary') ||
    cat.includes('revenue') ||
    cat.includes('receivable') ||
    cat.includes('retainer') ||
    /salary|payroll|client retainer|settled/.test(merch)
  );
}

function isPrivateOrUnsafeIp(ipRaw: string): boolean {
  const clean = ipRaw.replace(/^::ffff:/i, '').toLowerCase().trim();
  if (!clean) return true;
  if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) {
    return true;
  }
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  return net.isIPv6(clean) ? true : false;
}

function isPrivateOrUnsafeHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '').trim();
  if (
    !h ||
    h === 'localhost' ||
    h === 'metadata.google.internal' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost')
  ) {
    return true;
  }
  if (net.isIP(h)) {
    return isPrivateOrUnsafeIp(h);
  }
  return false;
}

async function resolveAndValidatePublicHost(hostname: string): Promise<boolean> {
  if (isPrivateOrUnsafeHost(hostname)) return false;
  const clean = hostname.replace(/^\[|\]$/g, '').trim();
  if (net.isIP(clean)) return !isPrivateOrUnsafeIp(clean);
  try {
    const records = await dns.promises.lookup(clean, { all: true });
    if (!Array.isArray(records) || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrUnsafeIp(rec.address));
  } catch {
    return false;
  }
}

function parseJsonOrSsePayload(rawText: string, contentType: string): any {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;
  if (!contentType.includes('text/event-stream')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // Fall through to SSE line scan
    }
  }
  const lines = trimmed.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith('data:')) {
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        return JSON.parse(payload);
      } catch {
        continue;
      }
    }
  }
  return null;
}

app.get('/api/skills/search', async (req, res) => {
  const queryText = String(req.query?.q || '').trim().slice(0, 120);
  const qLower = queryText.toLowerCase();

  const matchingCurated = CURATED_FINANCE_SKILLS.filter((item) => {
    if (!qLower) return true;
    const hay = `${item.name} ${item.slug} ${item.category} ${item.description} ${item.triggers}`.toLowerCase();
    return hay.includes(qLower);
  });

  const liveSkills: typeof CURATED_FINANCE_SKILLS = [];
  if (queryText.length >= 2) {
    try {
      const registryUrl = `https://skills.sh/api/skills?q=${encodeURIComponent(queryText)}&limit=10`;
      const upstream = await fetch(registryUrl, {
        headers: { Accept: 'application/json', 'User-Agent': 'LiddyFinanceAgent/1.0' },
        signal: AbortSignal.timeout(3500),
      });
      if (upstream.ok) {
        const body = await upstream.json().catch(() => null);
        const rows = Array.isArray(body?.skills) ? body.skills : Array.isArray(body) ? body : [];
        for (const r of rows.slice(0, 10)) {
          const slug = String(r?.slug || r?.skillId || r?.id || r?.name || '')
            .toLowerCase()
            .replace(/[^a-z0-9-_]/g, '-')
            .slice(0, 80);
          if (!slug) continue;
          const name = String(r?.name || r?.title || slug).slice(0, 100);
          const desc = String(r?.description || r?.summary || `Community skill imported from skills.sh (${slug}).`).slice(0, 260);
          const repo = String(r?.source || r?.repo || `skills.sh/${slug}`).slice(0, 120);
          liveSkills.push({
            id: `skill_sh_${slug}`,
            slug,
            name,
            description: desc,
            category: String(r?.category || 'skills.sh Registry').slice(0, 48),
            author: String(r?.author || r?.owner || 'skills.sh').slice(0, 60),
            repo,
            installs: Number(r?.installs || r?.downloads || 0) || 0,
            triggers: String(r?.triggers || slug.replace(/-/g, ', ')).slice(0, 140),
            sourceUrl: r?.url ? String(r.url) : `https://skills.sh/skills/${slug}`,
            instructionsMarkdown:
              typeof r?.instructionsMarkdown === 'string' && r.instructionsMarkdown.trim()
                ? r.instructionsMarkdown.slice(0, 12000)
                : `---\nname: ${slug}\ndescription: ${desc}\nsource: ${repo}\n---\n\n# ${name}\n\n## Role & Guidelines\n- Apply ${desc}\n- Adapt all computations, audit notes, charts, and CSV/PDF outputs to the user's financial workspace context.`,
          });
        }
      }
    } catch {
      // Upstream timeout or unreachable — gracefully rely on curated finance skills library
    }
  }

  const seenSlugs = new Set<string>();
  const combined: typeof CURATED_FINANCE_SKILLS = [];
  for (const item of [...liveSkills, ...matchingCurated]) {
    if (seenSlugs.has(item.slug)) continue;
    seenSlugs.add(item.slug);
    combined.push(item);
  }

  res.json({
    skills: combined,
    source: liveSkills.length > 0 ? 'skills.sh+curated' : 'curated',
  });
});

app.post('/api/mcp/inspect', async (req, res) => {
  const authUser = await verifyFirebaseUserToken(req);
  if (!authUser.ok || !authUser.uid) {
    return res.status(authUser.status || 401).json({
      ok: false,
      tools: [],
      error: authUser.error || 'Sign in required to inspect external MCP endpoints.',
    });
  }
  const started = Date.now();
  const endpointUrl = String(req.body?.endpointUrl || '').trim().slice(0, 512);
  const transport = String(req.body?.transport || 'http');
  const authType = String(req.body?.authType || 'none');
  const authToken = typeof req.body?.authToken === 'string' ? req.body.authToken.trim().slice(0, 512) : '';

  if (transport === 'oauth' || !endpointUrl) {
    return res.status(400).json({
      ok: false,
      tools: [],
      error: 'Google Workspace OAuth connectors authenticate directly with Google in the browser.',
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpointUrl);
  } catch {
    return res.status(400).json({ ok: false, tools: [], error: 'Enter a valid HTTP/HTTPS MCP endpoint URL.' });
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    return res.status(400).json({ ok: false, tools: [], error: 'Only http:// and https:// MCP endpoints are supported.' });
  }
  const isSafePublicHost = await resolveAndValidatePublicHost(parsedUrl.hostname);
  if (!isSafePublicHost) {
    return res.status(400).json({
      ok: false,
      tools: [],
      error: 'Localhost, private IP ranges, and internal metadata endpoints cannot be inspected.',
    });
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (authToken) {
    if (authType === 'api_key') {
      headers['x-api-key'] = authToken;
    } else {
      headers['Authorization'] = `Bearer ${authToken}`;
    }
  }

  try {
    const initResp = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers,
      redirect: 'manual',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'Liddy-AI-CFO', version: '1.0.0' },
        },
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (initResp.status >= 300 && initResp.status < 400) {
      return res.json({
        ok: false,
        tools: [],
        latencyMs: Date.now() - started,
        error: 'MCP endpoint returned a redirect which is blocked for security. Provide the final HTTPS URL directly.',
      });
    }

    const initSessionId = initResp.headers.get('mcp-session-id');
    const initText = await initResp.text();
    const initJson = parseJsonOrSsePayload(initText, initResp.headers.get('content-type') || '');

    if (!initResp.ok && initResp.status >= 400) {
      return res.json({
        ok: false,
        tools: [],
        latencyMs: Date.now() - started,
        error: `Remote server responded with HTTP ${initResp.status}. Verify endpoint URL and credentials.`,
      });
    }

    const listHeaders: Record<string, string> = { ...headers };
    if (initSessionId) listHeaders['mcp-session-id'] = initSessionId;

    let discoveredTools: string[] = [];
    try {
      const toolsResp = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: listHeaders,
        redirect: 'manual',
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
        signal: AbortSignal.timeout(4000),
      });
      const toolsText = await toolsResp.text();
      const toolsJson = parseJsonOrSsePayload(toolsText, toolsResp.headers.get('content-type') || '');
      const rawTools = toolsJson?.result?.tools;
      if (Array.isArray(rawTools)) {
        discoveredTools = rawTools
          .map((t: any) => String(t?.name || '').trim())
          .filter(Boolean)
          .slice(0, 40);
      }
    } catch {
      // Some minimal servers only return capabilities on initialize
    }

    return res.json({
      ok: true,
      serverName: String(initJson?.result?.serverInfo?.name || parsedUrl.hostname),
      protocolVersion: String(initJson?.result?.protocolVersion || '2025-03-26'),
      tools: discoveredTools,
      latencyMs: Date.now() - started,
    });
  } catch (err: any) {
    return res.json({
      ok: false,
      tools: [],
      latencyMs: Date.now() - started,
      error: err?.name === 'TimeoutError'
        ? 'MCP endpoint timed out after 4.5s.'
        : `Unable to complete MCP handshake (${sanitizePublicError(err, 'network error')}).`,
    });
  }
});

app.post('/api/gemini/agent', async (req, res) => {
  const FRIENDLY_ERROR =
    "Sorry, I wasn't able to proceed with that request right now. Please try again in a moment.";

  if (shouldSkipGeminiCall()) {
    const isMissingKey = !(process.env.API_KEY || process.env.GEMINI_API_KEY);
    return res.status(503).json({
      error: isMissingKey
        ? 'Gemini API key is not configured yet. Add GEMINI_API_KEY in Settings > Secrets.'
        : 'AI assistant is briefly cooling down after a rate limit. Please try again in a few seconds.',
    });
  }

  try {
    const {
      prompt,
      mode = 'chat',
      attachment,
      history = [],
      financialContext,
      activeSkills = [],
      activeConnectors = [],
      explicitSkills = [],
      explicitConnectors = [],
    } = req.body || {};
    const ai = getAiClient();

    const safeTxList: any[] = Array.isArray(financialContext?.transactions)
      ? financialContext.transactions.slice(0, 180)
      : [];
    const safeInvoices: any[] = Array.isArray(financialContext?.invoices)
      ? financialContext.invoices.slice(0, 60)
      : [];
    const currencySym = String(financialContext?.currencySymbol || '₹').slice(0, 6);
    const stockPortfolio = financialContext?.stockPortfolio || null;
    const watchlist: string[] = Array.isArray(financialContext?.watchlist) ? financialContext.watchlist.slice(0, 30) : [];

    // Working mutable snapshot inside this multi-turn loop so sequential tool calls see prior mutations
    let workingTx = safeTxList.map((t) => ({ ...t }));
    let workingInvoices = safeInvoices.map((inv) => ({ ...inv }));

    const pendingAdds: any[] = [];
    const pendingUpdatesMap = new Map<string, any>();
    const pendingDeletesSet = new Set<string>();
    const pendingInvoicePaid: Array<{ id: string; paymentMethod?: string }> = [];
    const activatedToolsSet = new Set<string>();
    const collectedCharts: Array<{
      id: string;
      title: string;
      subtitle?: string;
      chartType: 'bar' | 'pie' | 'trend';
      currencySymbol?: string;
      data: Array<{ label: string; value: number; secondaryValue?: number }>;
    }> = [];
    let collectedCsvExport: {
      filename: string;
      title: string;
      headers: string[];
      rows: string[][];
      rowCount: number;
      csvContent: string;
    } | null = null;
    let collectedPdfReport: {
      filename: string;
      title: string;
      subtitle?: string;
      generatedAt: string;
      currencySymbol?: string;
      requestedFormat?: string;
      kpis: Array<{ label: string; value: string; delta?: string }>;
      sections: Array<{
        heading: string;
        summary?: string;
        bullets?: string[];
        table?: { headers: string[]; rows: Array<Array<string | number>> };
      }>;
    } | null = null;

    const safeActiveSkills = Array.isArray(activeSkills) ? activeSkills.slice(0, 12) : [];
    const safeActiveConnectors = Array.isArray(activeConnectors) ? activeConnectors.slice(0, 14) : [];

    const startedAt = Date.now();
    const rawPromptStr = String(prompt || '');
    const promptLower = rawPromptStr.toLowerCase();

    const slashMatches = Array.from(rawPromptStr.matchAll(/(?:^|\s)\/([a-z0-9_-]{2,48})/gi)).map((m) =>
      String(m[1] || '').toLowerCase()
    );
    const atMatches = Array.from(rawPromptStr.matchAll(/(?:^|\s)@([a-z0-9_-]{2,48})/gi)).map((m) =>
      String(m[1] || '').toLowerCase()
    );
    const explicitSkillSlugs = new Set<string>([
      ...(Array.isArray(explicitSkills) ? explicitSkills.map((s: any) => String(s || '').toLowerCase()) : []),
      ...slashMatches,
    ]);
    const explicitConnectorSlugs = new Set<string>([
      ...(Array.isArray(explicitConnectors) ? explicitConnectors.map((c: any) => String(c || '').toLowerCase()) : []),
      ...atMatches,
    ]);

    const invokedSkills = safeActiveSkills.filter((sk: any) => {
      const slug = String(sk?.slug || '').toLowerCase();
      const nameSlug = String(sk?.name || '').toLowerCase().replace(/\s+/g, '-');
      return explicitSkillSlugs.has(slug) || explicitSkillSlugs.has(nameSlug);
    });

    const scoreConnectorRelevance = (c: any): number => {
      const slug = String(c?.slug || '').toLowerCase();
      const name = String(c?.name || '').toLowerCase();
      const cat = String(c?.category || '').toLowerCase();
      const toolsStr = Array.isArray(c?.toolsList) ? c.toolsList.join(' ').toLowerCase() : '';
      let score = 0;

      if (explicitConnectorSlugs.has(slug) || explicitConnectorSlugs.has(name.replace(/\s+/g, '-'))) {
        return 100;
      }
      if (slug && promptLower.includes(slug.replace(/-/g, ' '))) score += 8;
      if (name && promptLower.includes(name)) score += 8;

      if (slug.includes('gmail') || name.includes('gmail')) {
        if (/\b(email|mail|gmail|inbox|thread|message|vendor email|sent bill|receipt email)\b/.test(promptLower)) score += 6;
      }
      if (slug.includes('drive') || name.includes('drive')) {
        if (/\b(drive|google drive|file|files|folder|document|pdf|statement|recent docs)\b/.test(promptLower)) score += 6;
      }
      if (slug.includes('sheet') || name.includes('sheet')) {
        if (/\b(sheet|sheets|spreadsheet|workbook|excel|google sheet|rows)\b/.test(promptLower)) score += 6;
      }
      if (/\b(quickbooks|xero|accounting|bookkeeping)\b/.test(slug + ' ' + name + ' ' + cat)) {
        if (/\b(bookkeep|reconcile|trial balance|balance sheet|profit and loss|p&l|journal|audit|tax|gst|ledger)\b/.test(promptLower)) score += 5;
      }
      if (/\b(stripe|paypal|payout|billing)\b/.test(slug + ' ' + name + ' ' + cat)) {
        if (/\b(payout|stripe|paypal|payment|subscription|mrr|revenue|invoice)\b/.test(promptLower)) score += 5;
      }
      if (/\b(stock|market|portfolio|alpha|yahoo|finance|equity)\b/.test(slug + ' ' + name + ' ' + cat + ' ' + toolsStr)) {
        if (/\b(stock|share|ticker|portfolio|holding|market|equity|dividend|valuation)\b/.test(promptLower)) score += 5;
      }
      for (const toolToken of (Array.isArray(c?.toolsList) ? c.toolsList : [])) {
        const cleanTok = String(toolToken || '').toLowerCase().replace(/[_-]+/g, ' ');
        if (cleanTok.length >= 4 && promptLower.includes(cleanTok)) score += 4;
      }
      if (c?.workspaceSnippets && /\b(workspace|connected|my files|my emails|sync|recent)\b/.test(promptLower)) {
        score += 4;
      }
      return score;
    };

    const explicitlySelectedConnectors = safeActiveConnectors.filter((c: any) => scoreConnectorRelevance(c) >= 100);
    const autoSelectedConnectors =
      explicitlySelectedConnectors.length === 0
        ? safeActiveConnectors
            .map((c: any) => ({ c, score: scoreConnectorRelevance(c) }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 3)
            .map((entry) => entry.c)
        : [];
    const prioritizedConnectors =
      explicitlySelectedConnectors.length > 0 ? explicitlySelectedConnectors : autoSelectedConnectors;

    const isMutationOrAuditIntent = /\b(cleanse|deduplicate|normalize|delete transaction|remove transaction|add transaction|record expense|log expense|update transaction|mark .* paid|settle invoice|audit invoices|clean my ledger|fix categories)\b/i.test(
      promptLower
    );
    const isArtifactOrAnalysisIntent =
      Boolean(attachment?.data) ||
      /\b(visuali[sz]e|chart|graph|dashboard|csv|excel|spreadsheet|pdf|report|extract|analy[sz]e|bill|invoice|receipt|statement|summary|breakdown)\b/i.test(
        promptLower
      );
    const wantsFunctions = mode === 'agent' || isMutationOrAuditIntent || isArtifactOrAnalysisIntent;
    const wantsWebLookup =
      !attachment?.data &&
      (mode === 'web' ||
        (mode === 'chat' &&
          !isMutationOrAuditIntent &&
          !isArtifactOrAnalysisIntent &&
          /\b(live price|current price|latest news|stock price|share price|nifty|sensex|nasdaq|s&p 500|repo rate|fed rate|rbi rate|cpi inflation|bitcoin price|usd to inr|exchange rate)\b/.test(
            promptLower
          )));

    let systemInstruction =
      'You are an executive Chief Financial Officer and agentic financial operations advisor. ' +
      'STRICT SCOPE GUARDRAIL: You must ONLY assist with financial tasks—personal finance, expense ledger analysis, bookkeeping, data cleansing, parsing bill PDFs/receipts/CSVs, generating visual dashboards, CSV exports, PDF reports, invoice audits, tax planning, portfolio valuation, budgeting, financial ratios, cashflow modeling, and live market research. ' +
      'If a user asks for non-financial tasks (such as coding unrelated software, creative fiction, medical advice, general trivia, or non-financial automation), politely decline tool execution and redirect them to how you can help with their finances instead. ' +
      'OUTPUT HYGIENE RULES: NEVER output asterisks (*), double asterisks (**), markdown heading hashtags (#), or self-referential app watermarks/names in responses, chart titles, PDFs, or CSV headers. Use clean plain executive prose, clean plain headers, and hyphen bullets (-). ' +
      `All monetary figures default to workspace currency "${currencySym}". Be concise, structured, and direct.`;

    if (mode === 'agent' || isMutationOrAuditIntent || isArtifactOrAnalysisIntent) {
      systemInstruction +=
        ' AGENTIC EXECUTION & EXECUTIVE DELIVERABLES: When the user uploads a bill PDF/image/CSV or asks for reports, visualizations, dashboards, Word/DOCX, Excel/XLSX, CSV, Markdown, JSON, HTML, or PDF outputs, you MUST actively call generate_visual_dashboard (producing 2-3 complementary visual charts: category breakdown bar, trend area, and share pie whenever data supports it), export_csv_dashboard (for clean structured tabular datasets), and/or export_pdf_report (with 4 quantified KPIs including delta context, executive summary callouts per section, prioritized action items with financial impact, and structured breakdown tables, passing requestedFormat matching the exact format the user asked for). Extract real figures, dates, tax, and line items accurately from any uploaded bill.';
    } else if (mode === 'web') {
      systemInstruction +=
        ' WEB GROUNDING: Use Google Search grounding for live market quotes, macro rates, earnings, and financial news.';
    } else if (mode === 'ocr') {
      systemInstruction +=
        ' DOCUMENT VISION: Inspect attached receipts, invoices, or statements and extract crisp line items, dates, and totals.';
    }

    if (safeActiveSkills.length > 0) {
      const skillsPromptBlock = safeActiveSkills
        .map((sk: any) => {
          const slug = String(sk?.slug || '').toLowerCase();
          const isExplicit = invokedSkills.some((i: any) => String(i?.slug || '').toLowerCase() === slug);
          const title = String(sk?.name || sk?.slug || 'Custom Skill').slice(0, 80);
          const body = String(sk?.instructionsMarkdown || '').trim().slice(0, 900);
          return `### ${isExplicit ? '[EXPLICITLY INVOKED /' + slug + '] ' : ''}Skill: ${title} (${String(sk?.category || 'Finance').slice(0, 40)})\n${body}`;
        })
        .join('\n\n')
        .slice(0, 4500);
      systemInstruction += `\n\n[ACTIVE USER SKILLS (SKILL.md)]\nFollow these installed financial playbooks automatically whenever relevant (prioritize any marked [EXPLICITLY INVOKED]):\n${skillsPromptBlock}`;
    }

    if (safeActiveConnectors.length > 0) {
      const mcpBlock = safeActiveConnectors
        .map((c: any) => {
          const slug = String(c?.slug || '').toLowerCase();
          const toolsStr = Array.isArray(c?.toolsList) && c.toolsList.length > 0
            ? `tools=[${c.toolsList.slice(0, 8).join(', ')}]`
            : 'tools=[mcp-ready]';
          const accountNote = c?.accountEmail ? ` (${c.accountEmail})` : '';
          const tagLabel = explicitlySelectedConnectors.some((x: any) => String(x?.slug || '').toLowerCase() === slug)
            ? '[EXPLICIT @' + slug + '] '
            : autoSelectedConnectors.some((x: any) => String(x?.slug || '').toLowerCase() === slug)
            ? '[AUTO-MATCHED MCP] '
            : '';
          return `- ${tagLabel}${String(c?.name || c?.slug || 'Connector').slice(0, 80)}${accountNote} (${String(c?.transport || 'http')} · ${toolsStr})`;
        })
        .join('\n')
        .slice(0, 1800);

      const workspaceSnippets = safeActiveConnectors
        .map((c: any) => String(c?.workspaceSnippets || '').trim())
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 3200);

      systemInstruction += `\n\n[CONNECTED EXTERNAL INTEGRATIONS (MCP)]\n${mcpBlock}`;
      if (prioritizedConnectors.length > 0) {
        systemInstruction += `\nActive query focus MCP(s): ${prioritizedConnectors.map((c: any) => `@${c.slug} (${c.name})`).join(', ')}. Prioritize data and tool capabilities from these connectors for this query.`;
      }
      if (workspaceSnippets) {
        systemInstruction += `\n\n[LIVE GOOGLE WORKSPACE DATA SNAPSHOT]\nUse these real records fetched from the user's connected Google Workspace account when relevant:\n${workspaceSnippets}`;
      }
      systemInstruction +=
        '\nNote clearly when citing live workspace files/emails versus data from a user-added Custom MCP server (which runs remote tools outside this sandbox unless bridged).';
    }

    const executeFinancialTool = (name: string, args: any) => {
      activatedToolsSet.add(name);

      if (name === 'activate_financial_skill') {
        const skill = String(args?.skillName || 'cashflow_forensic');
        const playbooks: Record<string, string> = {
          cashflow_forensic:
            'Skill active: Inspect recurring vs discretionary burn, detect category concentration above 35%, reconcile income against outflows, and compute net monthly savings rate.',
          ledger_cleansing:
            'Skill active: Detect duplicate rows sharing date+merchant+amount, strip banking/UPI prefix clutter, standardize generic categories (General/Misc), and remove invalid 0-value rows.',
          tax_optimization:
            'Skill active: Group deductible business/software/health/utilities expenses cleanly, compute invoice GST/tax liability totals, and highlight missing documentation.',
          portfolio_rebalance:
            'Skill active: Evaluate unrealized gain/loss, position weights across holdings, cash buffer adequacy, and diversification alerts.',
          invoice_reconciliation:
            'Skill active: Compare unpaid vs paid receivables, highlight overdue items past dueDate, and reconcile paid bills into ledger income.',
        };
        return {
          status: 'activated',
          skill,
          guidance: playbooks[skill] || playbooks.cashflow_forensic,
        };
      }

      if (name === 'analyze_ledger_and_cashflow') {
        const catFilter = String(args?.categoryFilter || '').trim().toLowerCase();
        const merchFilter = String(args?.merchantFilter || '').trim().toLowerCase();
        const activeRows = workingTx.filter((t) => !pendingDeletesSet.has(t.id));
        const filtered = activeRows.filter((t) => {
          if (catFilter && !String(t.category || '').toLowerCase().includes(catFilter)) return false;
          if (merchFilter && !String(t.merchant || '').toLowerCase().includes(merchFilter)) return false;
          return true;
        });

        let totalOutflow = 0;
        let totalInflow = 0;
        let recurringTotal = 0;
        const categoryTotals: Record<string, { count: number; total: number }> = {};

        const seenSignatures = new Map<string, number>();
        let potentialDuplicates = 0;
        let messyMerchants = 0;
        let genericCategories = 0;
        let invalidAmounts = 0;

        for (const t of filtered) {
          const amt = Number(t.amount) || 0;
          if (amt <= 0) invalidAmounts += 1;
          if (/^(upi|pos|neft|imps|rtgs)[/:*\-\s]/i.test(String(t.merchant || '')) || /\s{2,}/.test(String(t.merchant || ''))) {
            messyMerchants += 1;
          }
          if (!t.category || ['general', 'other', 'misc', 'uncategorized'].includes(String(t.category).toLowerCase())) {
            genericCategories += 1;
          }
          const sig = `${t.date}|${normalizeMerchantLabel(t.merchant).toLowerCase()}|${amt.toFixed(2)}`;
          const count = (seenSignatures.get(sig) || 0) + 1;
          seenSignatures.set(sig, count);
          if (count > 1) potentialDuplicates += 1;

          if (isIncomeLikeTransaction(t)) {
            totalInflow += amt;
          } else {
            totalOutflow += amt;
            if (t.isRecurring) recurringTotal += amt;
            const cat = t.category || 'Uncategorized';
            if (!categoryTotals[cat]) categoryTotals[cat] = { count: 0, total: 0 };
            categoryTotals[cat].count += 1;
            categoryTotals[cat].total += amt;
          }
        }

        return {
          currencySymbol: currencySym,
          totalRecords: filtered.length,
          totalOutflow: Number(totalOutflow.toFixed(2)),
          totalInflow: Number(totalInflow.toFixed(2)),
          netCashflow: Number((totalInflow - totalOutflow).toFixed(2)),
          recurringSpend: Number(recurringTotal.toFixed(2)),
          categoryBreakdown: Object.entries(categoryTotals)
            .map(([category, info]) => ({ category, count: info.count, total: Number(info.total.toFixed(2)) }))
            .sort((a, b) => b.total - a.total),
          dataQualityIssues: {
            potentialDuplicates,
            messyMerchants,
            genericCategories,
            invalidAmounts,
          },
          sampleTransactions: filtered.slice(0, 35).map((t) => ({
            id: t.id,
            date: t.date,
            merchant: t.merchant,
            amount: t.amount,
            category: t.category,
            isRecurring: Boolean(t.isRecurring),
            status: t.status,
          })),
        };
      }

      if (name === 'cleanse_ledger_data') {
        const doDup = args?.removeDuplicates !== false;
        const doMerch = args?.normalizeMerchants !== false;
        const doCat = args?.standardizeCategories !== false;
        const doInvalid = args?.removeInvalidAmounts !== false;

        const seenSignatures = new Set<string>();
        let removedDuplicates = 0;
        let removedInvalid = 0;
        let normalizedMerchantsCount = 0;
        let recategorizedCount = 0;
        const sampleChanges: string[] = [];

        const nextWorking: any[] = [];
        for (const tx of workingTx) {
          if (pendingDeletesSet.has(tx.id)) continue;
          const amt = Number(tx.amount) || 0;

          if (doInvalid && (!Number.isFinite(amt) || amt <= 0)) {
            pendingDeletesSet.add(tx.id);
            removedInvalid += 1;
            if (sampleChanges.length < 8) sampleChanges.push(`Removed invalid entry "${tx.merchant}" (${amt})`);
            continue;
          }

          const cleanMerchant = doMerch ? normalizeMerchantLabel(tx.merchant) : tx.merchant;
          const cleanCategory = doCat ? inferCleanCategory(cleanMerchant, tx.category) : tx.category;
          const sig = `${tx.date}|${cleanMerchant.toLowerCase()}|${amt.toFixed(2)}`;

          if (doDup && seenSignatures.has(sig)) {
            pendingDeletesSet.add(tx.id);
            removedDuplicates += 1;
            if (sampleChanges.length < 8) sampleChanges.push(`Removed duplicate "${cleanMerchant}" (${amt} on ${tx.date})`);
            continue;
          }
          seenSignatures.add(sig);

          const patch: Record<string, any> = {};
          if (doMerch && cleanMerchant !== tx.merchant) {
            patch.merchant = cleanMerchant;
            normalizedMerchantsCount += 1;
          }
          if (doCat && cleanCategory !== tx.category) {
            patch.category = cleanCategory;
            recategorizedCount += 1;
          }

          if (Object.keys(patch).length > 0) {
            const existingPending = pendingUpdatesMap.get(tx.id) || {};
            const merged = { ...existingPending, ...patch };
            pendingUpdatesMap.set(tx.id, merged);
            if (merged.merchant !== undefined) tx.merchant = merged.merchant;
            if (merged.category !== undefined) tx.category = merged.category;
            if (merged.date !== undefined) tx.date = merged.date;
            if (merged.amount !== undefined) tx.amount = merged.amount;
            if (merged.isRecurring !== undefined) tx.isRecurring = merged.isRecurring;
            if (merged.notes !== undefined) tx.notes = merged.notes;
            if (sampleChanges.length < 8) {
              sampleChanges.push(`Cleaned "${tx.merchant}" -> ${tx.category}`);
            }
          }
          nextWorking.push(tx);
        }

        workingTx = nextWorking;
        return {
          status: 'cleansed',
          removedDuplicates,
          removedInvalid,
          normalizedMerchantsCount,
          recategorizedCount,
          remainingCount: workingTx.length,
          sampleChanges,
        };
      }

      if (name === 'add_or_update_transactions') {
        const additions = Array.isArray(args?.additions) ? args.additions : [];
        const updates = Array.isArray(args?.updates) ? args.updates : [];
        const addedItems: any[] = [];
        const updatedIds: string[] = [];

        for (const item of additions.slice(0, 20)) {
          const cleanMerch = normalizeMerchantLabel(String(item?.merchant || 'Recorded Item'));
          const amt = Math.max(0, Number(item?.amount) || 0);
          if (amt <= 0) continue;
          const newEntry = {
            merchant: cleanMerch,
            amount: amt,
            category: String(item?.category || inferCleanCategory(cleanMerch, '')),
            date: String(item?.date || new Date().toISOString().split('T')[0]).slice(0, 10),
            isRecurring: Boolean(item?.isRecurring),
            paymentMethod: ['UPI', 'CARD', 'CASH', 'SCAN_RECEIPT', 'INVOICE'].includes(String(item?.paymentMethod))
              ? item.paymentMethod
              : 'UPI',
            notes: item?.notes ? String(item.notes).slice(0, 300) : 'Recorded by Liddy Agent',
          };
          pendingAdds.push(newEntry);
          workingTx.unshift({ id: `pending-${pendingAdds.length}`, status: 'completed', ...newEntry });
          addedItems.push(newEntry);
        }

        for (const upd of updates.slice(0, 50)) {
          if (!upd?.id) continue;
          const target = workingTx.find((t) => t.id === upd.id);
          if (!target) continue;
          const patch: Record<string, any> = {};
          if (upd.merchant !== undefined) patch.merchant = String(upd.merchant).slice(0, 160);
          if (upd.amount !== undefined) patch.amount = Math.max(0, Number(upd.amount) || 0);
          if (upd.category !== undefined) patch.category = String(upd.category).slice(0, 80);
          if (upd.date !== undefined) patch.date = String(upd.date).slice(0, 32);
          if (upd.isRecurring !== undefined) patch.isRecurring = Boolean(upd.isRecurring);
          if (upd.notes !== undefined) patch.notes = String(upd.notes).slice(0, 400);
          if (Object.keys(patch).length > 0) {
            const existingPending = pendingUpdatesMap.get(upd.id) || {};
            pendingUpdatesMap.set(upd.id, { ...existingPending, ...patch });
            if (patch.merchant !== undefined) target.merchant = patch.merchant;
            if (patch.amount !== undefined) target.amount = patch.amount;
            if (patch.category !== undefined) target.category = patch.category;
            if (patch.date !== undefined) target.date = patch.date;
            if (patch.isRecurring !== undefined) target.isRecurring = patch.isRecurring;
            if (patch.notes !== undefined) target.notes = patch.notes;
            updatedIds.push(upd.id);
          }
        }

        return {
          status: 'applied',
          addedCount: addedItems.length,
          addedItems,
          updatedCount: updatedIds.length,
          updatedIds,
        };
      }

      if (name === 'delete_transactions') {
        const ids: string[] = Array.isArray(args?.transactionIds) ? args.transactionIds.map(String) : [];
        let deleted = 0;
        for (const id of ids) {
          if (workingTx.some((t) => t.id === id)) {
            pendingDeletesSet.add(id);
            deleted += 1;
          }
        }
        workingTx = workingTx.filter((t) => !pendingDeletesSet.has(t.id));
        return { status: 'deleted', deletedCount: deleted };
      }

      if (name === 'audit_invoices_and_receivables') {
        const markPaidIds: string[] = Array.isArray(args?.markPaidInvoiceIds) ? args.markPaidInvoiceIds.map(String) : [];
        const method = ['UPI', 'CARD', 'CASH', 'INVOICE'].includes(String(args?.paymentMethod))
          ? String(args.paymentMethod)
          : 'UPI';

        let newlySettled = 0;
        for (const invId of markPaidIds) {
          const target = workingInvoices.find((i) => i.id === invId);
          if (target && target.paymentStatus !== 'paid') {
            target.paymentStatus = 'paid';
            pendingInvoicePaid.push({ id: invId, paymentMethod: method });
            newlySettled += 1;
          }
        }

        const paid = workingInvoices.filter((i) => i.paymentStatus === 'paid');
        const unpaid = workingInvoices.filter((i) => i.paymentStatus !== 'paid');
        return {
          currencySymbol: currencySym,
          totalInvoices: workingInvoices.length,
          paidCount: paid.length,
          paidTotal: Number(paid.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0).toFixed(2)),
          unpaidCount: unpaid.length,
          unpaidTotal: Number(unpaid.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0).toFixed(2)),
          taxCollectedOrBilled: Number(workingInvoices.reduce((s, i) => s + (Number(i.taxTotal) || 0), 0).toFixed(2)),
          newlySettledCount: newlySettled,
          invoices: workingInvoices.slice(0, 20).map((i) => ({
            id: i.id,
            invoiceNumber: i.invoiceNumber,
            clientName: i.clientName,
            grandTotal: i.grandTotal,
            paymentStatus: i.paymentStatus,
            dueDate: i.dueDate,
          })),
        };
      }

      if (name === 'analyze_financial_ratios_and_portfolio') {
        const outflow = workingTx
          .filter((t) => !isIncomeLikeTransaction(t))
          .reduce((s, t) => s + (Number(t.amount) || 0), 0);
        const inflow = workingTx
          .filter((t) => isIncomeLikeTransaction(t))
          .reduce((s, t) => s + (Number(t.amount) || 0), 0);
        const paidInvoicesTotal = workingInvoices
          .filter((i) => i.paymentStatus === 'paid')
          .reduce((s, i) => s + (Number(i.grandTotal) || 0), 0);

        const totalRevenue = inflow + paidInvoicesTotal + (Number(args?.monthlyIncomeAssumption) || 0);
        const savingsRatePct = totalRevenue > 0 ? ((totalRevenue - outflow) / totalRevenue) * 100 : 0;

        const portValue = Number(stockPortfolio?.totalValue) || 0;
        const portInvested = Number(stockPortfolio?.totalInvested) || 0;
        const portGain = portValue - portInvested;
        const portGainPct = portInvested > 0 ? (portGain / portInvested) * 100 : 0;

        return {
          currencySymbol: currencySym,
          totalSpend: Number(outflow.toFixed(2)),
          recognizedIncome: Number(totalRevenue.toFixed(2)),
          savingsRatePercent: Number(savingsRatePct.toFixed(2)),
          stockPortfolio: {
            brokerName: stockPortfolio?.brokerName || 'Connected Broker',
            totalValue: portValue,
            totalInvested: portInvested,
            unrealizedGain: Number(portGain.toFixed(2)),
            unrealizedReturnPercent: Number(portGainPct.toFixed(2)),
            holdings: Array.isArray(stockPortfolio?.holdings) ? stockPortfolio.holdings.slice(0, 15) : [],
          },
          watchlistCount: watchlist.length,
          watchlist,
        };
      }

      if (name === 'generate_visual_dashboard') {
        const rawCharts = Array.isArray(args?.charts) ? args.charts : [];
        let created = 0;
        for (const ch of rawCharts.slice(0, 3)) {
          const dataRows = Array.isArray(ch?.data)
            ? ch.data
                .slice(0, 16)
                .map((d: any) => ({
                  label: String(d?.label || d?.name || 'Item').slice(0, 28),
                  value: Math.round((Number(d?.value) || 0) * 100) / 100,
                  ...(d?.secondaryValue !== undefined
                    ? { secondaryValue: Math.round((Number(d.secondaryValue) || 0) * 100) / 100 }
                    : {}),
                }))
                .filter((d: any) => Number.isFinite(d.value))
            : [];
          if (dataRows.length === 0) continue;
          const chartType: 'bar' | 'pie' | 'trend' =
            ch?.chartType === 'pie'
              ? 'pie'
              : ch?.chartType === 'area' || ch?.chartType === 'trend'
              ? 'trend'
              : 'bar';
          collectedCharts.push({
            id: `chart_${Date.now()}_${collectedCharts.length + 1}`,
            title: String(ch?.title || 'Financial Breakdown').slice(0, 90),
            subtitle: ch?.subtitle ? String(ch.subtitle).slice(0, 140) : undefined,
            chartType,
            currencySymbol: ch?.valuePrefix !== undefined ? String(ch.valuePrefix).slice(0, 6) : currencySym,
            data: dataRows,
          });
          created += 1;
        }
        return { status: 'rendered', chartCount: created };
      }

      if (name === 'export_csv_dashboard') {
        const safeHeaders = Array.isArray(args?.headers)
          ? args.headers.map((h: any) => String(h || 'Column').slice(0, 60)).slice(0, 14)
          : ['Item', 'Category', 'Amount'];
        const safeRows = Array.isArray(args?.rows)
          ? args.rows.slice(0, 200).map((r: any) =>
              Array.isArray(r) ? r.slice(0, safeHeaders.length).map((c: any) => String(c ?? '').slice(0, 180)) : [String(r ?? '')]
            )
          : [];
        const escapeCsvCell = (val: string) => {
          const clean = String(val ?? '');
          return /[",\n\r]/.test(clean) ? `"${clean.replace(/"/g, '""')}"` : clean;
        };
        const csvContent = [
          safeHeaders.map(escapeCsvCell).join(','),
          ...safeRows.map((row: string[]) => row.map(escapeCsvCell).join(',')),
        ].join('\n');
        const baseName = String(args?.filename || 'financial-dashboard.csv')
          .replace(/liddy-/gi, '')
          .replace(/[^a-zA-Z0-9._-]/g, '-')
          .replace(/(\.csv)?$/i, '.csv');
        collectedCsvExport = {
          filename: baseName,
          title: (sanitizeCleanLine(args?.title) || 'Financial CSV Dashboard').slice(0, 100),
          headers: safeHeaders.map((h: string) => sanitizeCleanLine(h) || h),
          rows: safeRows,
          rowCount: safeRows.length,
          csvContent,
        };
        return {
          status: 'generated',
          filename: baseName,
          rowCount: safeRows.length,
          columns: safeHeaders.length,
        };
      }

      if (name === 'export_pdf_report') {
        const baseName = String(args?.filename || 'executive-financial-report.pdf')
          .replace(/liddy-/gi, '')
          .replace(/[^a-zA-Z0-9._-]/g, '-')
          .replace(/(\.pdf)?$/i, '.pdf');
        const reqFmtRaw = String(args?.requestedFormat || '').toLowerCase().trim();
        const requestedFormat = ['pdf', 'docx', 'md', 'xlsx', 'csv', 'json', 'html'].includes(reqFmtRaw)
          ? reqFmtRaw
          : undefined;
        const kpis = Array.isArray(args?.kpis)
          ? args.kpis.slice(0, 6).map((k: any) => ({
              label: (sanitizeCleanLine(k?.label) || 'Metric').slice(0, 40),
              value: (sanitizeCleanLine(k?.value) || '0').slice(0, 40),
              delta: k?.delta ? sanitizeCleanLine(k.delta).slice(0, 40) : undefined,
            }))
          : [];
        const sections: Array<{
          heading: string;
          summary?: string;
          bullets?: string[];
          table?: { headers: string[]; rows: Array<Array<string | number>> };
        }> = Array.isArray(args?.sections)
          ? args.sections.slice(0, 8).map((s: any) => ({
              heading: (sanitizeCleanLine(s?.heading) || 'Analysis').slice(0, 80),
              summary: s?.summary ? sanitizeCleanLine(s.summary).slice(0, 260) : undefined,
              bullets: Array.isArray(s?.bullets)
                ? s.bullets.slice(0, 8).map((b: any) => sanitizeCleanLine(b).slice(0, 240)).filter(Boolean)
                : [],
            }))
          : [];
        const table =
          args?.table && Array.isArray(args.table.headers) && Array.isArray(args.table.rows)
            ? {
                headers: args.table.headers.slice(0, 8).map((h: any) => sanitizeCleanLine(h).slice(0, 40)),
                rows: args.table.rows.slice(0, 60).map((r: any) =>
                  Array.isArray(r) ? r.slice(0, 8).map((c: any) => sanitizeCleanLine(c).slice(0, 60)) : []
                ),
              }
            : undefined;
        if (table && table.headers.length > 0 && table.rows.length > 0) {
          sections.push({
            heading: 'Structured Data Breakdown',
            bullets: [],
            table,
          });
        }
        collectedPdfReport = {
          filename: baseName,
          title: (sanitizeCleanLine(args?.title) || 'Executive Financial Report').slice(0, 100),
          subtitle: args?.subtitle ? sanitizeCleanLine(args.subtitle).slice(0, 140) || undefined : undefined,
          generatedAt: new Date().toISOString().split('T')[0],
          currencySymbol: currencySym,
          requestedFormat,
          kpis,
          sections,
        };
        return {
          status: 'compiled',
          filename: baseName,
          requestedFormat: requestedFormat || 'pdf',
          kpiCount: kpis.length,
          sectionCount: sections.length,
        };
      }

      return { error: 'Tool not applicable outside financial workflows.' };
    };

    // Precompute deterministic digest so chat/web responses answer immediately without extra tool round-trips
    const quickLedgerSummary = executeFinancialTool('analyze_ledger_and_cashflow', {});
    const quickRatioSummary = executeFinancialTool('analyze_financial_ratios_and_portfolio', {});
    // Reset activatedToolsSet since precomputation is passive context, not a user-visible tool step
    activatedToolsSet.clear();

    const rawHistory: Array<{ role: 'user' | 'model'; text: string }> = Array.isArray(history)
      ? history
          .filter((h: any) => h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string' && h.text.trim())
          .slice(-4)
          .map((h: any) => ({ role: h.role as 'user' | 'model', text: String(h.text).trim().slice(0, 900) }))
      : [];

    while (rawHistory.length > 0 && rawHistory[0].role !== 'user') {
      rawHistory.shift();
    }
    const contents: any[] = [];
    for (const h of rawHistory) {
      const prev = contents[contents.length - 1];
      if (prev && prev.role === h.role) {
        prev.parts[0].text += `\n${h.text}`;
      } else {
        contents.push({ role: h.role, parts: [{ text: h.text }] });
      }
    }

    const digestCats = Array.isArray((quickLedgerSummary as any).categoryBreakdown)
      ? (quickLedgerSummary as any).categoryBreakdown
          .slice(0, 6)
          .map((c: any) => `${c.category}: ${currencySym}${c.total} (${c.count})`)
          .join(', ')
      : 'None';
    const digestRecentTx = Array.isArray((quickLedgerSummary as any).sampleTransactions)
      ? (quickLedgerSummary as any).sampleTransactions
          .slice(0, 6)
          .map((t: any) => `${t.date} | ${t.merchant} | ${currencySym}${t.amount} | ${t.category}`)
          .join('; ')
      : 'None';

    const contextSummaryHeader =
      `[Workspace Financial Digest]\n` +
      `Currency: ${currencySym} | Spend: ${currencySym}${(quickLedgerSummary as any).totalOutflow || 0} | ` +
      `Inflow: ${currencySym}${(quickLedgerSummary as any).totalInflow || 0} | Net: ${currencySym}${(quickLedgerSummary as any).netCashflow || 0} | ` +
      `Recurring: ${currencySym}${(quickLedgerSummary as any).recurringSpend || 0}\n` +
      `Top Categories: ${digestCats || 'None'}\n` +
      `Invoices (${workingInvoices.length}): Unpaid=${workingInvoices.filter((i) => i.paymentStatus !== 'paid').length}, Paid=${workingInvoices.filter((i) => i.paymentStatus === 'paid').length}\n` +
      `Portfolio: Value=${currencySym}${(quickRatioSummary as any).stockPortfolio?.totalValue || 0}, Gain=${currencySym}${(quickRatioSummary as any).stockPortfolio?.unrealizedGain || 0} (${(quickRatioSummary as any).stockPortfolio?.unrealizedReturnPercent || 0}%), Watchlist=[${watchlist.join(', ') || 'None'}]\n` +
      `Recent Tx: ${digestRecentTx || 'None'}\n\n`;

    const userParts: any[] = [];
    if (attachment && attachment.data) {
      const mimeLower = String(attachment.mimeType || '').toLowerCase();
      const nameLower = String(attachment.name || '').toLowerCase();
      const isPlainTextDoc =
        mimeLower.startsWith('text/') ||
        mimeLower.includes('csv') ||
        mimeLower.includes('json') ||
        /\.(csv|txt|tsv|json)$/i.test(nameLower);
      if (isPlainTextDoc) {
        try {
          const decodedText = Buffer.from(String(attachment.data), 'base64').toString('utf8').slice(0, 28000);
          userParts.push({
            text: `[Attached Data File: ${attachment.name || 'document.csv'}]\n${decodedText}\n`,
          });
        } catch {
          userParts.push({
            inlineData: {
              mimeType: 'text/plain',
              data: attachment.data,
            },
          });
        }
      } else {
        userParts.push({
          inlineData: {
            mimeType: attachment.mimeType || 'image/jpeg',
            data: attachment.data,
          },
        });
      }
    }
    userParts.push({
      text: `${contextSummaryHeader}${
        prompt || (attachment ? 'Analyze this uploaded financial document, extract key line items, and prepare charts/CSV/PDF deliverables.' : 'Provide a financial overview of my workspace.')
      }`,
    });

    if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
      contents.push({ role: 'model', parts: [{ text: 'Understood. Continuing financial review.' }] });
    }
    contents.push({ role: 'user', parts: userParts });

    const useWebSearch = Boolean(wantsWebLookup && mode !== 'ocr' && !attachment?.data);
    const wantsStream =
      Boolean(req.body?.stream) || String(req.headers.accept || '').includes('text/event-stream');

    const buildAgentConfig = (
      allowWeb: boolean,
      allowFunctions: boolean,
      thinkingLevel: ThinkingLevel,
      timeoutMs: number,
      modelName: string
    ) => {
      const activeTools: any[] = [];
      if (allowWeb) activeTools.push({ googleSearch: {} });
      if (allowFunctions) activeTools.push({ functionDeclarations: FINANCIAL_AGENT_TOOLS });

      const config: any = {
        systemInstruction,
        abortSignal: AbortSignal.timeout(timeoutMs),
        thinkingConfig: {
          thinkingLevel: modelName === 'gemini-3.5-flash-lite' ? ThinkingLevel.MINIMAL : thinkingLevel,
        },
      };
      if (activeTools.length > 0) {
        config.tools = activeTools;
      }
      if (allowWeb && allowFunctions) {
        config.toolConfig = { includeServerSideToolInvocations: true };
      }
      return config;
    };

    const callAgentModel = async (
      allowWeb: boolean,
      allowFunctions: boolean,
      thinkingLevel: ThinkingLevel = ThinkingLevel.LOW,
      timeoutMs = 11000,
      modelName = 'gemini-4-hydrogen'
    ) => {
      return ai.models.generateContent({
        model: modelName,
        contents,
        config: buildAgentConfig(allowWeb, allowFunctions, thinkingLevel, timeoutMs, modelName),
      });
    };

    const callAgentModelStream = async (
      allowWeb: boolean,
      allowFunctions: boolean,
      thinkingLevel: ThinkingLevel = ThinkingLevel.LOW,
      timeoutMs = 12000,
      modelName = 'gemini-4-hydrogen'
    ) => {
      return ai.models.generateContentStream({
        model: modelName,
        contents,
        config: buildAgentConfig(allowWeb, allowFunctions, thinkingLevel, timeoutMs, modelName),
      });
    };

    let activeAllowWeb = useWebSearch;
    let activeAllowFunctions = wantsFunctions && !useWebSearch;
    let activeModel =
      Date.now() < hydrogenSlowUntil || Date.now() < hydrogenCooldownUntil
        ? 'gemini-3.5-flash-lite'
        : 'gemini-4-hydrogen';

    let responseText = '';
    let collectedGroundingChunks: any[] = [];

    const writeAgentSse = (payload: any) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const runStreamingTurn = async (
        allowWeb: boolean,
        allowFunctions: boolean,
        modelName: string,
        timeoutMs: number
      ) => {
        const stream = await callAgentModelStream(
          allowWeb,
          allowFunctions,
          modelName === 'gemini-3.5-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
          timeoutMs,
          modelName
        );
        let turnText = '';
        const turnCalls: any[] = [];
        const turnModelParts: any[] = [];
        for await (const chunk of stream) {
          const chunkParts = chunk?.candidates?.[0]?.content?.parts || [];
          for (const p of chunkParts) {
            if (p.functionCall) {
              turnCalls.push(p.functionCall);
              turnModelParts.push(p);
            }
          }
          if (Array.isArray(chunk?.functionCalls)) {
            for (const fc of chunk.functionCalls) {
              if (!turnCalls.some((x) => x === fc || (x.id && x.id === fc.id))) {
                turnCalls.push(fc);
              }
            }
          }
          const gChunks = chunk?.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (Array.isArray(gChunks) && gChunks.length > 0) {
            collectedGroundingChunks = gChunks;
          }
          const piece = chunk?.text || '';
          if (piece) {
            turnText += piece;
            if (turnCalls.length === 0) {
              writeAgentSse({ type: 'delta', text: piece });
            }
          }
        }
        return { turnText, turnCalls, turnModelParts };
      };

      let turnResult: { turnText: string; turnCalls: any[]; turnModelParts: any[] };
      try {
        turnResult = await runStreamingTurn(
          activeAllowWeb,
          activeAllowFunctions,
          activeModel,
          activeModel === 'gemini-4-hydrogen' ? 11000 : 14000
        );
      } catch (firstErr: any) {
        const firstStatus = Number(firstErr?.status || firstErr?.code || 0);
        const isTransientFirst = firstStatus === 503 || firstStatus === 500 || isDeadlineOrTimeoutError(firstErr);
        if ((isQuotaError(firstErr) || isTransientFirst) && activeModel === 'gemini-4-hydrogen') {
          markHydrogenUnavailable(firstErr);
          activeModel = 'gemini-3.5-flash-lite';
          try {
            turnResult = await runStreamingTurn(activeAllowWeb, activeAllowFunctions, 'gemini-3.5-flash-lite', 14000);
          } catch (liteErr: any) {
            if (isQuotaError(liteErr)) throw liteErr;
            activeAllowWeb = false;
            activeAllowFunctions = false;
            turnResult = await runStreamingTurn(false, false, 'gemini-3.5-flash-lite', 13000);
          }
        } else if (isQuotaError(firstErr)) {
          throw firstErr;
        } else {
          activeAllowWeb = false;
          activeAllowFunctions = false;
          turnResult = await runStreamingTurn(false, false, 'gemini-3.5-flash-lite', 13000);
        }
      }

      let step = 0;
      while (
        activeAllowFunctions &&
        turnResult.turnCalls.length > 0 &&
        step < 3 &&
        Date.now() - startedAt < 22000
      ) {
        step += 1;
        contents.push({
          role: 'model',
          parts:
            turnResult.turnModelParts.length > 0
              ? turnResult.turnModelParts
              : turnResult.turnCalls.map((fc: any) => ({ functionCall: fc })),
        });

        const fnResponseParts = turnResult.turnCalls.map((fc: any) => {
          const result = executeFinancialTool(fc.name, fc.args || {});
          return {
            functionResponse: {
              id: fc.id,
              name: fc.name,
              response: { result },
            },
          };
        });
        contents.push({ role: 'user', parts: fnResponseParts });
        try {
          turnResult = await runStreamingTurn(activeAllowWeb, step < 2, activeModel, 11000);
        } catch (stepErr: any) {
          if ((isQuotaError(stepErr) || isDeadlineOrTimeoutError(stepErr)) && activeModel === 'gemini-4-hydrogen') {
            markHydrogenUnavailable(stepErr);
            activeModel = 'gemini-3.5-flash-lite';
            try {
              turnResult = await runStreamingTurn(activeAllowWeb, step < 2, 'gemini-3.5-flash-lite', 13000);
              continue;
            } catch {
              break;
            }
          }
          if (isQuotaError(stepErr)) throw stepErr;
          break;
        }
      }

      responseText =
        turnResult.turnText.trim() ||
        'I have completed your financial analysis and prepared the requested deliverables.';
    } else {
      let response: any;
      try {
        response = await callAgentModel(
          activeAllowWeb,
          activeAllowFunctions,
          ThinkingLevel.LOW,
          activeModel === 'gemini-4-hydrogen' ? 11000 : 14000,
          activeModel
        );
      } catch (firstErr: any) {
        const firstStatus = Number(firstErr?.status || firstErr?.code || 0);
        const isTransientFirst = firstStatus === 503 || firstStatus === 500 || isDeadlineOrTimeoutError(firstErr);
        if ((isQuotaError(firstErr) || isTransientFirst) && activeModel === 'gemini-4-hydrogen') {
          markHydrogenUnavailable(firstErr);
          activeModel = 'gemini-3.5-flash-lite';
          console.warn('[API /api/gemini/agent] Failing over to gemini-3.5-flash-lite:', firstErr?.message || firstErr);
          if (firstStatus === 503) {
            await new Promise((r) => setTimeout(r, 400));
          }
          try {
            response = await callAgentModel(
              activeAllowWeb,
              activeAllowFunctions,
              ThinkingLevel.MINIMAL,
              14000,
              'gemini-3.5-flash-lite'
            );
          } catch (liteErr: any) {
            if (isQuotaError(liteErr)) throw liteErr;
            activeAllowWeb = false;
            activeAllowFunctions = false;
            response = await callAgentModel(false, false, ThinkingLevel.MINIMAL, 13000, 'gemini-3.5-flash-lite');
          }
        } else if (isQuotaError(firstErr)) {
          throw firstErr;
        } else {
          activeAllowWeb = false;
          activeAllowFunctions = false;
          response = await callAgentModel(false, false, ThinkingLevel.MINIMAL, 13000, 'gemini-3.5-flash-lite');
        }
      }

      let step = 0;
      while (
        activeAllowFunctions &&
        response?.functionCalls &&
        response.functionCalls.length > 0 &&
        step < 3 &&
        Date.now() - startedAt < 22000
      ) {
        step += 1;
        const candidateContent = response.candidates?.[0]?.content;
        if (candidateContent) {
          contents.push(candidateContent);
        }

        const fnResponseParts = response.functionCalls.map((fc: any) => {
          const result = executeFinancialTool(fc.name, fc.args || {});
          return {
            functionResponse: {
              id: fc.id,
              name: fc.name,
              response: { result },
            },
          };
        });

        contents.push({ role: 'user', parts: fnResponseParts });
        try {
          response = await callAgentModel(activeAllowWeb, step < 2, ThinkingLevel.LOW, 11000, activeModel);
        } catch (stepErr: any) {
          if ((isQuotaError(stepErr) || isDeadlineOrTimeoutError(stepErr)) && activeModel === 'gemini-4-hydrogen') {
            markHydrogenUnavailable(stepErr);
            activeModel = 'gemini-3.5-flash-lite';
            try {
              response = await callAgentModel(activeAllowWeb, step < 2, ThinkingLevel.MINIMAL, 13000, 'gemini-3.5-flash-lite');
              continue;
            } catch (liteStepErr: any) {
              if (isQuotaError(liteStepErr)) throw liteStepErr;
              break;
            }
          }
          if (isQuotaError(stepErr)) throw stepErr;
          break;
        }
      }

      collectedGroundingChunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      responseText =
        response?.text?.trim() ||
        'I have completed your financial analysis and prepared the requested deliverables.';
    }

    // Deterministic safeguard: if user requested chart/CSV/PDF artifacts in Agent Mode and any wasn't emitted via tool calls, synthesize from markdown table or workspace ledger
    const wantsChartArtifact = /\b(visuali[sz]e|chart|graph|dashboard)\b/i.test(promptLower);
    const wantsCsvArtifact = /\b(csv|spreadsheet|excel|dashboard file)\b/i.test(promptLower);
    const wantsPdfArtifact = /\b(pdf|report)\b/i.test(promptLower);

    if ((mode === 'agent' || isArtifactOrAnalysisIntent) && (wantsChartArtifact || wantsCsvArtifact || wantsPdfArtifact)) {
      // Extract markdown table rows if Gemini produced a table in its response text
      const extractedTable: { headers: string[]; rows: string[][] } | null = (() => {
        const lines = responseText.split('\n').map((l) => l.trim());
        for (let i = 0; i < lines.length - 2; i++) {
          if (lines[i].startsWith('|') && lines[i + 1].startsWith('|') && /^\|[\s:|-]+\|$/.test(lines[i + 1])) {
            const parseRow = (line: string) =>
              line
                .replace(/^\|/, '')
                .replace(/\|$/, '')
                .split('|')
                .map((c) => c.trim());
            const headers = parseRow(lines[i]);
            const rows: string[][] = [];
            for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) {
              const cells = parseRow(lines[j]);
              if (cells.length > 0) rows.push(cells);
            }
            if (headers.length >= 2 && rows.length > 0) {
              return { headers, rows };
            }
          }
        }
        return null;
      })();

      const fallbackCats = Array.isArray((quickLedgerSummary as any).categoryBreakdown)
        ? (quickLedgerSummary as any).categoryBreakdown.slice(0, 8)
        : [];

      if (wantsChartArtifact && collectedCharts.length === 0) {
        if (extractedTable && extractedTable.rows.length > 0) {
          const numColIdx = extractedTable.headers.findIndex((_, idx) =>
            idx > 0 && extractedTable.rows.some((r) => /[\d]/.test(r[idx] || ''))
          );
          if (numColIdx > 0) {
            const chartPoints = extractedTable.rows
              .slice(0, 12)
              .map((r) => {
                const rawNum = Number(String(r[numColIdx] || '').replace(/[^0-9.-]/g, ''));
                return {
                  label: String(r[0] || 'Item').slice(0, 26),
                  value: Number.isFinite(rawNum) ? rawNum : 0,
                };
              })
              .filter((d) => d.value > 0);
            if (chartPoints.length > 0) {
              collectedCharts.push({
                id: `chart_${Date.now()}_${collectedCharts.length + 1}`,
                title: attachment?.name ? `${attachment.name} Breakdown` : 'Extracted Financial Visualization',
                subtitle: 'Generated automatically from structured analysis',
                chartType: 'bar',
                currencySymbol: currencySym,
                data: chartPoints,
              });
              activatedToolsSet.add('generate_visual_dashboard');
            }
          }
        }
        if (collectedCharts.length === 0 && fallbackCats.length > 0) {
          collectedCharts.push({
            id: `chart_${Date.now()}_${collectedCharts.length + 1}`,
            title: 'Spending Allocation by Category',
            subtitle: 'Live workspace ledger visualization',
            chartType: 'bar',
            currencySymbol: currencySym,
            data: fallbackCats.map((c: any) => ({ label: String(c.category || 'Category'), value: Number(c.total) || 0 })),
          });
          activatedToolsSet.add('generate_visual_dashboard');
        }
      }

      if (wantsCsvArtifact && !collectedCsvExport) {
        const csvHeaders = extractedTable?.headers || ['Date', 'Merchant', 'Category', 'Method', 'Amount'];
        const csvRows =
          extractedTable?.rows ||
          workingTx.slice(0, 60).map((t) => [
            String(t.date || ''),
            String(t.merchant || ''),
            String(t.category || 'Other'),
            String(t.paymentMethod || ''),
            String(t.amount || 0),
          ]);
        if (csvRows.length > 0) {
          const escapeCsv = (val: string) =>
            /[",\n\r]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
          const csvContent = [
            csvHeaders.map(escapeCsv).join(','),
            ...csvRows.map((r) => r.map(escapeCsv).join(',')),
          ].join('\n');
          collectedCsvExport = {
            filename: 'financial-dashboard.csv',
            title: attachment?.name ? `${attachment.name} CSV Dashboard` : 'Financial CSV Dashboard',
            headers: csvHeaders,
            rows: csvRows,
            rowCount: csvRows.length,
            csvContent,
          };
          activatedToolsSet.add('export_csv_dashboard');
        }
      }

      if (wantsPdfArtifact && !collectedPdfReport) {
        const summaryLines = responseText
          .split('\n')
          .map((l) => sanitizeCleanLine(l))
          .filter((l) => l.length > 8 && !l.startsWith('|'))
          .slice(0, 6);
        const totalOut = Number((quickLedgerSummary as any).totalOutflow || 0);
        const totalIn = Number((quickLedgerSummary as any).totalInflow || 0);
        const fallbackTable =
          extractedTable ||
          (fallbackCats.length > 0
            ? {
                headers: ['Category', 'Count', 'Total'],
                rows: fallbackCats.map((c: any) => [
                  String(c.category),
                  String(c.count),
                  `${currencySym}${Number(c.total || 0).toLocaleString()}`,
                ]),
              }
            : undefined);
        const pdfSections: Array<{
          heading: string;
          bullets?: string[];
          table?: { headers: string[]; rows: Array<Array<string | number>> };
        }> = [
          {
            heading: 'Key Findings & Executive Summary',
            bullets: summaryLines.length > 0 ? summaryLines : ['Structured analysis completed cleanly.'],
          },
        ];
        if (fallbackTable && fallbackTable.headers.length > 0 && fallbackTable.rows.length > 0) {
          pdfSections.push({
            heading: 'Category & Line-Item Breakdown',
            bullets: [],
            table: fallbackTable,
          });
        }
        collectedPdfReport = {
          filename: 'executive-financial-report.pdf',
          title: attachment?.name ? `Analysis Report: ${attachment.name}` : 'Executive Financial Report',
          subtitle: 'Summary & Financial Statement Analysis',
          generatedAt: new Date().toISOString().split('T')[0],
          currencySymbol: currencySym,
          kpis: [
            { label: 'Total Spend', value: `${currencySym}${totalOut.toLocaleString()}` },
            { label: 'Total Inflow', value: `${currencySym}${totalIn.toLocaleString()}` },
            { label: 'Net Cashflow', value: `${currencySym}${(totalIn - totalOut).toLocaleString()}` },
          ],
          sections: pdfSections,
        };
        activatedToolsSet.add('export_pdf_report');
      }
    }

    // Annotate explicitly invoked /skills, trigger-matched skills, and explicit or auto-selected @MCP connectors
    for (const sk of invokedSkills) {
      activatedToolsSet.add(`skill:/${String(sk?.slug || sk?.name || 'custom').slice(0, 32)}`);
    }
    for (const sk of safeActiveSkills) {
      const trigList = String(sk?.triggers || '')
        .split(',')
        .map((t: string) => t.trim().toLowerCase())
        .filter((t: string) => t.length >= 2);
      if (trigList.some((tr: string) => promptLower.includes(tr))) {
        activatedToolsSet.add(`skill:${String(sk?.slug || sk?.name || 'custom').slice(0, 32)}`);
      }
    }
    for (const conn of prioritizedConnectors) {
      const prefix = explicitlySelectedConnectors.includes(conn) ? 'mcp:@' : 'mcp-auto:';
      activatedToolsSet.add(`${prefix}${String(conn?.slug || conn?.name || 'connector').slice(0, 32)}`);
    }

    const groundingChunks = collectedGroundingChunks;
    const groundingUrls = groundingChunks
      ?.map((c: any) => ({
        title: c.web?.title || 'Financial Source',
        uri: c.web?.uri || '#',
      }))
      .filter((x: any) => x.uri !== '#');

    const updateTransactions = Array.from(pendingUpdatesMap.entries()).map(([id, updates]) => ({
      id,
      updates,
    }));

    const ledgerOperations = {
      ...(pendingAdds.length > 0 ? { addTransactions: pendingAdds } : {}),
      ...(updateTransactions.length > 0 ? { updateTransactions } : {}),
      ...(pendingDeletesSet.size > 0 ? { deleteTransactionIds: Array.from(pendingDeletesSet) } : {}),
      ...(pendingInvoicePaid.length > 0 ? { markInvoicesPaid: pendingInvoicePaid } : {}),
    };

    const sanitizedText = sanitizeGeneratedProse(responseText);
    const sanitizedCharts = collectedCharts.map((ch) => ({
      ...ch,
      title: sanitizeCleanLine(ch.title) || 'Financial Breakdown',
      subtitle: ch.subtitle ? sanitizeCleanLine(ch.subtitle) : undefined,
      data: ch.data.map((pt) => ({ ...pt, label: sanitizeCleanLine(pt.label) || pt.label })),
    }));
    const sanitizedCsv = collectedCsvExport
      ? {
          ...collectedCsvExport,
          title: sanitizeCleanLine(collectedCsvExport.title) || 'Financial CSV Dashboard',
        }
      : null;
    const sanitizedPdf = collectedPdfReport
      ? {
          ...collectedPdfReport,
          title: sanitizeCleanLine(collectedPdfReport.title) || 'Executive Financial Report',
          subtitle: collectedPdfReport.subtitle ? sanitizeCleanLine(collectedPdfReport.subtitle) || undefined : undefined,
          kpis: collectedPdfReport.kpis.map((k) => ({
            label: sanitizeCleanLine(k.label) || k.label,
            value: sanitizeCleanLine(k.value) || k.value,
          })),
          sections: collectedPdfReport.sections.map((sec) => ({
            ...sec,
            heading: sanitizeCleanLine(sec.heading) || sec.heading,
            bullets: sec.bullets?.map((b) => sanitizeCleanLine(b)).filter(Boolean),
          })),
        }
      : null;

    const finalPayload = {
      text: sanitizedText,
      groundingUrls: groundingUrls || [],
      activatedTools: Array.from(activatedToolsSet),
      ledgerOperations,
      charts: sanitizedCharts,
      csvExport: sanitizedCsv,
      pdfReport: sanitizedPdf,
    };

    if (wantsStream && res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'done', ...finalPayload })}\n\n`);
      return res.end();
    }
    res.json(finalPayload);
  } catch (err: any) {
    const errMsg = String(err?.message || err || 'Unknown agent error');
    const errCode = Number(err?.status || err?.code || 0);
    console.warn('[API /api/gemini/agent] Error:', errCode || '', errMsg);
    markQuotaExhausted(err);
    const status = isQuotaError(err)
      ? 429
      : isDeadlineOrTimeoutError(err)
      ? 504
      : errCode === 503
      ? 503
      : 502;
    recordFailure(status >= 500 ? 'error' : 'warning', 'AI', '/api/gemini/agent', status, errMsg.slice(0, 320));
    const message =
      status === 429
        ? 'AI rate limit reached across both primary and fallback models. Please wait a moment and try again.'
        : status === 504
        ? 'The AI response took too long to complete. Please try a shorter prompt or retry in a moment.'
        : status === 503
        ? 'The AI service is momentarily busy. Please try again in a few seconds.'
        : FRIENDLY_ERROR;
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
      return res.end();
    }
    res.status(status).json({ error: message });
  }
});

// ==========================================
// 2. RECEIPT & HANDWRITTEN BILL OCR TO DIGITAL INVOICE
// ==========================================
app.post('/api/gemini/receipt', async (req, res) => {
  if (shouldSkipGeminiCall()) {
    return res.status(503).json({ error: 'Receipt OCR service temporarily unavailable. Please try again shortly.' });
  }

  try {
    const { base64Data, mimeType } = req.body || {};
    if (!base64Data) {
      return res.status(400).json({ error: 'Missing receipt or bill image data.' });
    }

    const ai = getAiClient();
    const response = await generateWithHydrogenFailover(ai, {
      contents: {
        parts: [
          { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64Data } },
          {
            text:
              'You are an expert OCR engine for printed receipts and handwritten paper bills. Carefully read every line item, merchant header, address/phone, invoice/bill number, date, currency symbol or code, quantities, unit prices, taxes/GST, subtotal, and grand total. Return clean raw JSON only.',
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            merchant: { type: Type.STRING },
            amount: { type: Type.NUMBER },
            date: { type: Type.STRING },
            category: { type: Type.STRING },
            invoiceNumber: { type: Type.STRING },
            senderDetails: { type: Type.STRING },
            currency: { type: Type.STRING },
            subtotal: { type: Type.NUMBER },
            taxTotal: { type: Type.NUMBER },
            notes: { type: Type.STRING },
            isHandwritten: { type: Type.BOOLEAN },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  description: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                  unitPrice: { type: Type.NUMBER },
                  taxPercent: { type: Type.NUMBER },
                  total: { type: Type.NUMBER },
                },
                required: ['description', 'quantity', 'unitPrice', 'total'],
              },
            },
          },
          required: ['merchant', 'amount', 'category'],
        },
      },
    });

    const raw = response.text?.trim() || '';
    if (raw) {
      const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(clean);
      const amountNum = Number(parsed?.amount) || 0;
      const items =
        Array.isArray(parsed?.items) && parsed.items.length > 0
          ? parsed.items.map((it: any) => {
              const qty = Math.max(1, Number(it?.quantity) || 1);
              const total = Number(it?.total) || Number(it?.unitPrice) * qty || 0;
              const unitPrice = Number(it?.unitPrice) || (qty > 0 ? total / qty : total);
              return {
                description: String(it?.description || 'Item').slice(0, 140),
                quantity: qty,
                unitPrice: Math.round(unitPrice * 100) / 100,
                taxPercent: Math.max(0, Number(it?.taxPercent) || 0),
                total: Math.round(total * 100) / 100,
              };
            })
          : [
              {
                description: `${String(parsed?.merchant || 'Scanned Bill').slice(0, 80)} (${String(parsed?.category || 'General')})`,
                quantity: 1,
                unitPrice: amountNum,
                taxPercent: 0,
                total: amountNum,
              },
            ];

      return res.json({
        merchant: String(parsed?.merchant || 'Scanned Merchant').slice(0, 160),
        amount: amountNum,
        date: String(parsed?.date || new Date().toISOString().split('T')[0]).slice(0, 10),
        category: String(parsed?.category || 'Shopping').slice(0, 80),
        invoiceNumber: parsed?.invoiceNumber ? String(parsed.invoiceNumber).slice(0, 64) : undefined,
        senderDetails: parsed?.senderDetails ? String(parsed.senderDetails).slice(0, 300) : undefined,
        currency: parsed?.currency ? String(parsed.currency).slice(0, 8) : undefined,
        subtotal: Number(parsed?.subtotal) || Math.max(0, amountNum - (Number(parsed?.taxTotal) || 0)),
        taxTotal: Math.max(0, Number(parsed?.taxTotal) || 0),
        notes: parsed?.notes ? String(parsed.notes).slice(0, 400) : undefined,
        isHandwritten: Boolean(parsed?.isHandwritten),
        items,
      });
    }
    res.status(422).json({ error: 'Could not extract receipt fields from this image.' });
  } catch (err: any) {
    console.warn('[API /api/gemini/receipt] Error:', err?.message || err);
    markQuotaExhausted(err);
    res.status(isQuotaError(err) ? 429 : 502).json({ error: err?.message || 'Receipt OCR failed.' });
  }
});

// ==========================================
// 3. IMAGE GENERATION (GOALS & CONCEPT VISUALS)
// ==========================================
function buildDeterministicConceptSvg(promptText: string): string {
  const clean = String(promptText || 'Strategic Concept').trim();
  const safeTitle = escapeHtml(clean.slice(0, 74) + (clean.length > 74 ? '...' : ''));
  const lower = clean.toLowerCase();

  let palette = { bg1: '#0F172A', bg2: '#1E293B', accent1: '#38BDF8', accent2: '#818CF8', warm: '#F59E0B' };
  if (lower.includes('café') || lower.includes('cafe') || lower.includes('coffee') || lower.includes('roast') || lower.includes('bakery')) {
    palette = { bg1: '#1C1410', bg2: '#3B2518', accent1: '#F59E0B', accent2: '#FBBF24', warm: '#D97706' };
  } else if (lower.includes('ev') || lower.includes('solar') || lower.includes('green') || lower.includes('sustainability') || lower.includes('nature') || lower.includes('plant')) {
    palette = { bg1: '#052E16', bg2: '#064E3B', accent1: '#34D399', accent2: '#10B981', warm: '#A7F3D0' };
  } else if (lower.includes('studio') || lower.includes('design') || lower.includes('office') || lower.includes('minimal') || lower.includes('architect')) {
    palette = { bg1: '#18181B', bg2: '#27272A', accent1: '#F4F4F5', accent2: '#38BDF8', warm: '#F59E0B' };
  }

  const words = clean
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 4);
  const chipLabels = words.length > 0 ? words : ['Vision', 'Concept', 'Blueprint'];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="72%" cy="32%" r="55%">
      <stop offset="0%" stop-color="${palette.accent1}" stop-opacity="0.35"/>
      <stop offset="60%" stop-color="${palette.accent2}" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="${palette.bg1}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="arch" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.02"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#sky)"/>
  <rect width="1280" height="720" fill="url(#glow)"/>
  <g stroke="#FFFFFF" stroke-opacity="0.06" stroke-width="1">
    <line x1="0" y1="540" x2="1280" y2="540"/>
    <line x1="160" y1="0" x2="160" y2="720"/>
    <line x1="640" y1="0" x2="640" y2="720"/>
    <line x1="1120" y1="0" x2="1120" y2="720"/>
  </g>
  <circle cx="940" cy="230" r="140" fill="${palette.accent1}" fill-opacity="0.16" stroke="${palette.accent1}" stroke-opacity="0.45" stroke-width="2"/>
  <circle cx="940" cy="230" r="88" fill="${palette.warm}" fill-opacity="0.18"/>
  <path d="M160 540 L380 280 L560 410 L760 220 L1120 540 Z" fill="url(#arch)" stroke="${palette.accent2}" stroke-opacity="0.4" stroke-width="2"/>
  <rect x="680" y="320" width="380" height="220" rx="18" fill="#0B1120" fill-opacity="0.7" stroke="${palette.accent1}" stroke-opacity="0.45" stroke-width="2"/>
  <polyline points="720,480 790,440 855,455 935,380 1020,355" fill="none" stroke="${palette.accent1}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="935" cy="380" r="8" fill="${palette.warm}"/>
  <circle cx="1020" cy="355" r="9" fill="${palette.accent1}"/>
  <text x="96" y="130" fill="${palette.accent1}" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="700" letter-spacing="4">VISION CONCEPT RENDER</text>
  <text x="96" y="185" fill="#FFFFFF" font-family="system-ui, -apple-system, sans-serif" font-size="38" font-weight="800">${safeTitle}</text>
  <g transform="translate(96, 600)">
    ${chipLabels
      .map(
        (w, i) =>
          `<g transform="translate(${i * 195}, 0)"><rect width="175" height="44" rx="10" fill="#FFFFFF" fill-opacity="0.1" stroke="#FFFFFF" stroke-opacity="0.2"/><text x="87" y="28" text-anchor="middle" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="600">${escapeHtml(w)}</text></g>`
      )
      .join('')}
  </g>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function extractConceptSearchQueries(prompt: string): string[] {
  const stopWords = new Set([
    'a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'by', 'for', 'with', 'that', 'this',
    'from', 'into', 'near', 'beside', 'over', 'under', 'about', 'create', 'generate', 'draw', 'make',
    'show', 'build', 'high', 'resolution', 'photorealistic', 'realistic', 'lighting', 'cinematic',
    'modern', 'ultra', 'style', 'aesthetic', 'concept', 'visual', 'image', 'picture', 'design',
    'render', 'illustration', 'artwork', 'photo', 'scene', 'background', 'detailed', '4k', '8k', 'hd',
  ]);
  const tokens = prompt
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase()));

  const unique: string[] = [];
  for (const t of tokens) {
    if (!unique.some((u) => u.toLowerCase() === t.toLowerCase())) {
      unique.push(t);
    }
  }

  const queries: string[] = [];
  if (unique.length >= 4) queries.push(unique.slice(0, 4).join(' '));
  if (unique.length >= 3) queries.push(unique.slice(0, 3).join(' '));
  if (unique.length >= 2) queries.push(unique.slice(0, 2).join(' '));
  if (unique.length >= 1) queries.push(unique[0]);
  if (queries.length === 0) queries.push(prompt.slice(0, 60));
  return queries;
}

async function fetchImageUrlAsDataUrl(targetUrl: string, timeoutMs = 9000): Promise<string | null> {
  try {
    const parsed = new URL(String(targetUrl || '').trim());
    if (parsed.protocol !== 'https:') return null;
    const isSafeHost = await resolveAndValidatePublicHost(parsed.hostname);
    if (!isSafeHost) return null;

    const resp = await fetch(parsed.toString(), {
      headers: { 'User-Agent': 'LiddyVisionStudio/1.0' },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (resp.status >= 300 && resp.status < 400) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!resp.ok || !ct.startsWith('image/')) return null;
    if (ct.includes('svg')) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 6000 || buf.length > 6_000_000) return null;
    return `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

async function fetchOpenverseImageDataUrl(prompt: string): Promise<string | null> {
  try {
    const queries = extractConceptSearchQueries(prompt);
    for (const q of queries) {
      const apiUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=8`;
      const resp = await fetch(apiUrl, {
        headers: { 'User-Agent': 'LiddyVisionStudio/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) continue;
      const json: any = await resp.json().catch(() => ({}));
      const results = Array.isArray(json?.results) ? json.results : [];
      if (results.length === 0) continue;

      for (const item of results.slice(0, 5)) {
        const candidates = [item?.url, item?.thumbnail].filter(
          (u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u)
        );
        for (const candidate of candidates) {
          if (/icon|logo|flag|diagram|svg/i.test(candidate)) continue;
          const dataUrl = await fetchImageUrlAsDataUrl(candidate, 8000);
          if (dataUrl) return dataUrl;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchWikimediaConceptPhotoDataUrl(prompt: string): Promise<string | null> {
  try {
    const queries = extractConceptSearchQueries(prompt);
    for (const q of queries.slice(0, 2)) {
      // Pass 1: Wikipedia Article PageImages (real topic photos, not PDF/DjVu scans)
      const articleSearchUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        q
      )}&gsrnamespace=0&gsrlimit=8&prop=pageimages&piprop=original|thumbnail&pithumbsize=1280&format=json&origin=*`;
      const articleResp = await fetch(articleSearchUrl, {
        headers: { 'User-Agent': 'LiddyVisionStudio/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (articleResp.ok) {
        const articleJson: any = await articleResp.json().catch(() => ({}));
        const pages = Object.values(articleJson?.query?.pages || {}) as any[];
        for (const p of pages) {
          const targetUrl = String(p?.thumbnail?.source || p?.original?.source || '');
          if (!targetUrl) continue;
          if (/icon|logo|flag|map|diagram|coat_of_arms|\.svg/i.test(targetUrl)) continue;
          const dataUrl = await fetchImageUrlAsDataUrl(targetUrl, 9000);
          if (dataUrl) return dataUrl;
        }
      }

      // Pass 2: Wikimedia Commons image files
      const fileSearchUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        q
      )}&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1280&format=json&origin=*`;
      const fileResp = await fetch(fileSearchUrl, {
        headers: { 'User-Agent': 'LiddyVisionStudio/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (fileResp.ok) {
        const fileJson: any = await fileResp.json().catch(() => ({}));
        const pages = Object.values(fileJson?.query?.pages || {}) as any[];
        for (const p of pages) {
          const info = p?.imageinfo?.[0];
          const mime = String(info?.mime || '').toLowerCase();
          const targetUrl = String(info?.thumburl || info?.url || '');
          if (!targetUrl) continue;
          if (!mime.includes('jpeg') && !mime.includes('jpg') && !mime.includes('png') && !mime.includes('webp')) continue;
          if (/icon|logo|flag|map|diagram|coat_of_arms/i.test(targetUrl)) continue;
          const dataUrl = await fetchImageUrlAsDataUrl(targetUrl, 9000);
          if (dataUrl) return dataUrl;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

type VisualStylePresetServer =
  | 'auto'
  | 'photorealistic'
  | 'cinematic'
  | 'editorial_3d'
  | 'illustration'
  | 'watercolor';

type VisualAspectRatioServer = '16:9' | '1:1' | '4:3' | '9:16';

const STYLE_PRESET_MAP: Record<
  VisualStylePresetServer,
  { label: string; positive: string; negative: string; preferredModels: string[] }
> = {
  auto: {
    label: 'Balanced Studio',
    positive: 'high detail, balanced composition, clean lighting, crisp sharp focus',
    negative: 'blurry, low quality, distorted, watermark, signature, text artifact',
    preferredModels: [
      'Deliberate',
      "ICBINP - I Can't Believe It's Not Photography",
      'Dreamshaper',
      'AbsoluteReality',
      'AlbedoBase XL (SDXL)',
      'stable_diffusion',
    ],
  },
  photorealistic: {
    label: 'Photorealistic',
    positive: 'editorial photography, natural golden lighting, 35mm lens, shallow depth of field, realistic textures, ultra crisp focus',
    negative: 'cartoon, anime, 3d render, painting, blurry, watermark, deformed, plastic skin',
    preferredModels: [
      "ICBINP - I Can't Believe It's Not Photography",
      'AbsoluteReality',
      'Realistic Vision',
      'majicMIX realistic',
      'Deliberate',
      'stable_diffusion',
    ],
  },
  cinematic: {
    label: 'Cinematic',
    positive: 'cinematic film still, atmospheric moody lighting, anamorphic depth, rich color grading, dramatic composition',
    negative: 'flat lighting, snapshot, amateur, blurry, watermark, distorted, low contrast',
    preferredModels: [
      'Dreamshaper',
      'Deliberate',
      'AbsoluteReality',
      'Juggernaut XL',
      'AlbedoBase XL (SDXL)',
      'stable_diffusion',
    ],
  },
  editorial_3d: {
    label: 'Editorial 3D',
    positive: 'tactile 3d architectural render, smooth matte clay and brushed metal materials, soft global illumination, clean studio pedestal',
    negative: 'noisy photograph, messy clutter, sketch, blurry, watermark, text',
    preferredModels: [
      'Dreamshaper',
      'Deliberate',
      'AlbedoBase XL (SDXL)',
      'stable_diffusion',
    ],
  },
  illustration: {
    label: 'Illustration',
    positive: 'modern editorial gouache and ink illustration, expressive crisp linework, harmonious color palette, crafted composition',
    negative: 'photorealistic photograph, grainy noise, blurry, watermark, distorted',
    preferredModels: [
      'Dreamshaper',
      'Deliberate',
      'Anything v5',
      'AlbedoBase XL (SDXL)',
      'stable_diffusion',
    ],
  },
  watercolor: {
    label: 'Watercolor',
    positive: 'fine art watercolor painting on textured cold-press cotton paper, translucent pigment washes, delicate brushwork, luminous highlights',
    negative: '3d cgi render, neon digital photography, harsh plastic, watermark, blurry',
    preferredModels: [
      'Dreamshaper',
      'Deliberate',
      'AlbedoBase XL (SDXL)',
      'stable_diffusion',
    ],
  },
};

const ASPECT_RATIO_DIMS: Record<
  VisualAspectRatioServer,
  { hordeW: number; hordeH: number; safeW: number; safeH: number; hfW: number; hfH: number; geminiRatio: string }
> = {
  '16:9': { hordeW: 704, hordeH: 448, safeW: 640, safeH: 384, hfW: 832, hfH: 448, geminiRatio: '16:9' },
  '1:1': { hordeW: 576, hordeH: 576, safeW: 512, safeH: 512, hfW: 768, hfH: 768, geminiRatio: '1:1' },
  '4:3': { hordeW: 640, hordeH: 448, safeW: 576, safeH: 448, hfW: 768, hfH: 576, geminiRatio: '4:3' },
  '9:16': { hordeW: 448, hordeH: 704, safeW: 384, safeH: 640, hfW: 448, hfH: 832, geminiRatio: '9:16' },
};

function normalizeStylePreset(raw: unknown): VisualStylePresetServer {
  const s = String(raw || 'auto').toLowerCase();
  if (s === 'photorealistic' || s === 'cinematic' || s === 'editorial_3d' || s === 'illustration' || s === 'watercolor') {
    return s;
  }
  return 'auto';
}

function normalizeAspectRatio(raw: unknown): VisualAspectRatioServer {
  const s = String(raw || '16:9');
  if (s === '1:1' || s === '4:3' || s === '9:16') return s;
  return '16:9';
}

function buildStyledPrompt(basePrompt: string, style: VisualStylePresetServer): { styledPrompt: string; negativePrompt: string } {
  const spec = STYLE_PRESET_MAP[style];
  const artDirection =
    style === 'auto'
      ? 'editorial art direction, crisp balanced composition, refined natural studio lighting, rich surface textures, ultra-clean focal hierarchy, no garbled text or watermarks'
      : `${spec.positive}, refined focal hierarchy, museum-grade color balance, no garbled text or watermarks`;
  const styledPrompt = `${basePrompt.trim()} — ${artDirection}`;
  return {
    styledPrompt: styledPrompt.slice(0, 950),
    negativePrompt: spec.negative,
  };
}

let cachedHordeModels: { fetchedAt: number; activeNames: Set<string> } = {
  fetchedAt: 0,
  activeNames: new Set(),
};

async function getActiveAiHordeModels(): Promise<Set<string>> {
  if (Date.now() - cachedHordeModels.fetchedAt < 120_000 && cachedHordeModels.activeNames.size > 0) {
    return cachedHordeModels.activeNames;
  }
  try {
    const resp = await fetch('https://aihorde.net/api/v2/status/models?type=image', {
      headers: { 'Client-Agent': 'LiddyVisionStudio:1.0:rupk03793@gmail.com' },
      signal: AbortSignal.timeout(6000),
    });
    if (resp.ok) {
      const list = (await resp.json().catch(() => [])) as any[];
      const set = new Set<string>();
      for (const m of Array.isArray(list) ? list : []) {
        if (Number(m?.count || 0) > 0 && typeof m?.name === 'string') {
          set.add(m.name);
        }
      }
      if (set.size > 0) {
        cachedHordeModels = { fetchedAt: Date.now(), activeNames: set };
      }
    }
  } catch {}
  return cachedHordeModels.activeNames;
}

interface ImageJobResultPayload {
  imageUrl: string;
  format: 'raster' | 'vector-fallback';
  mode: 'ai-raster' | 'ai-vector-fallback' | 'offline-vector-fallback';
  statusMessage: string;
  provider: string;
  model?: string;
}

interface InternalImageJob {
  jobId: string;
  prompt: string;
  style: VisualStylePresetServer;
  aspectRatio: VisualAspectRatioServer;
  status: 'queued' | 'processing' | 'fallback' | 'completed' | 'failed' | 'cancelled';
  provider: string;
  model?: string;
  stageLabel: string;
  queuePosition: number | null;
  waitTimeSec: number | null;
  progressPercent: number;
  createdAtMs: number;
  hordeId?: string;
  cancelled: boolean;
  forceFallback: boolean;
  result?: ImageJobResultPayload;
  error?: string;
}

const runtimeImageJobs = new Map<string, InternalImageJob>();

function serializeImageJob(job: InternalImageJob) {
  return {
    jobId: job.jobId,
    status: job.status,
    provider: job.provider,
    model: job.model,
    stageLabel: job.stageLabel,
    queuePosition: job.queuePosition,
    waitTimeSec: job.waitTimeSec,
    progressPercent: job.progressPercent,
    elapsedSec: Math.max(0, Math.round((Date.now() - job.createdAtMs) / 1000)),
    result: job.result,
    error: job.error,
  };
}

function pruneOldImageJobs() {
  const cutoff = Date.now() - 15 * 60 * 1000;
  runtimeImageJobs.forEach((job, key) => {
    if (job.createdAtMs < cutoff) {
      runtimeImageJobs.delete(key);
    }
  });
  if (runtimeImageJobs.size > 80) {
    const keys = Array.from(runtimeImageJobs.keys());
    for (let i = 0; i < keys.length - 80; i++) {
      runtimeImageJobs.delete(keys[i]);
    }
  }
}

async function generateViaCloudflareFlux(styledPrompt: string, aspectRatio: VisualAspectRatioServer): Promise<ImageJobResultPayload | null> {
  if (!runtimeAiImageConfig.cloudflareEnabled || !runtimeAiImageConfig.cloudflareAccountId || !runtimeAiImageConfig.cloudflareApiToken) {
    return null;
  }
  try {
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
      runtimeAiImageConfig.cloudflareAccountId
    )}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${runtimeAiImageConfig.cloudflareApiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: `${styledPrompt} (${aspectRatio} composition)`,
        num_steps: 4,
      }),
      signal: AbortSignal.timeout(18000),
    });
    const json: any = await resp.json().catch(() => ({}));
    const b64 = json?.result?.image;
    if (!resp.ok || typeof b64 !== 'string' || b64.length < 1000) {
      const msg = json?.errors?.[0]?.message || `Cloudflare FLUX returned HTTP ${resp.status}`;
      recordFailure('warning', 'AI', 'Cloudflare Workers AI (FLUX.1-schnell)', resp.status || 502, msg);
      return null;
    }
    return {
      imageUrl: `data:image/jpeg;base64,${b64}`,
      format: 'raster',
      mode: 'ai-raster',
      provider: 'Cloudflare Workers AI',
      model: 'FLUX.1-schnell',
      statusMessage: 'Generated in high speed with FLUX.1-schnell.',
    };
  } catch (err: any) {
    recordFailure('warning', 'AI', 'Cloudflare Workers AI (FLUX.1-schnell)', 502, String(err?.message || err));
    return null;
  }
}

async function generateViaHuggingFaceFlux(styledPrompt: string, aspectRatio: VisualAspectRatioServer): Promise<ImageJobResultPayload | null> {
  if (!runtimeAiImageConfig.huggingfaceEnabled || !runtimeAiImageConfig.huggingfaceToken) {
    return null;
  }
  const dims = ASPECT_RATIO_DIMS[aspectRatio];
  try {
    const resp = await fetch('https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${runtimeAiImageConfig.huggingfaceToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputs: styledPrompt,
        parameters: {
          width: dims.hordeW,
          height: dims.hordeH,
          num_inference_steps: 4,
        },
      }),
      signal: AbortSignal.timeout(25000),
    });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!resp.ok || !ct.startsWith('image/')) {
      const errBody = await resp.text().catch(() => '');
      recordFailure('warning', 'AI', 'Hugging Face FLUX.1-schnell', resp.status || 502, errBody.slice(0, 220) || `HTTP ${resp.status}`);
      return null;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 4000) return null;
    const mime = ct.split(';')[0] || 'image/jpeg';
    return {
      imageUrl: `data:${mime};base64,${buf.toString('base64')}`,
      format: 'raster',
      mode: 'ai-raster',
      provider: 'Hugging Face Inference',
      model: 'FLUX.1-schnell',
      statusMessage: 'Generated with FLUX.1-schnell on Hugging Face.',
    };
  } catch (err: any) {
    recordFailure('warning', 'AI', 'Hugging Face FLUX.1-schnell', 502, String(err?.message || err));
    return null;
  }
}

async function cancelAiHordeJob(hordeId: string | undefined, apiKey: string) {
  if (!hordeId) return;
  try {
    await fetch(`https://aihorde.net/api/v2/generate/status/${encodeURIComponent(hordeId)}`, {
      method: 'DELETE',
      headers: {
        apikey: apiKey,
        'Client-Agent': 'LiddyVisionStudio:1.0:rupk03793@gmail.com',
      },
      signal: AbortSignal.timeout(4000),
    });
  } catch {}
}

async function runFastMatchFallback(rawPrompt: string, style: VisualStylePresetServer, job?: InternalImageJob): Promise<ImageJobResultPayload> {
  if (job) {
    job.status = 'fallback';
    job.provider = 'Openverse & Wikimedia';
    job.stageLabel = 'Matching high-resolution visual references...';
    job.progressPercent = Math.max(job.progressPercent, 76);
  }

  const openverseDataUrl = await fetchOpenverseImageDataUrl(rawPrompt);
  if (openverseDataUrl) {
    return {
      imageUrl: openverseDataUrl,
      format: 'raster',
      mode: 'ai-raster',
      provider: 'Openverse Photography',
      model: STYLE_PRESET_MAP[style].label,
      statusMessage: 'Matched high-resolution photography to your concept.',
    };
  }

  const wikimediaDataUrl = await fetchWikimediaConceptPhotoDataUrl(rawPrompt);
  if (wikimediaDataUrl) {
    return {
      imageUrl: wikimediaDataUrl,
      format: 'raster',
      mode: 'ai-raster',
      provider: 'Wikimedia Commons',
      model: STYLE_PRESET_MAP[style].label,
      statusMessage: 'Matched encyclopedia photography to your concept.',
    };
  }

  if (Boolean(process.env.API_KEY || process.env.GEMINI_API_KEY) && !shouldSkipGeminiCall()) {
    try {
      const ai = getAiClient();
      const svgResp = await generateWithHydrogenFailover(ai, {
        contents: `Create a detailed 1280x720 SVG illustration directly depicting: "${rawPrompt}".
Rules:
- Return ONLY raw valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">...</svg> code.
- Use rich linearGradient/radialGradient backgrounds, layered scene elements, depth shadows and recognizable illustrated objects matching the prompt.
- Do NOT wrap in markdown backticks. Do NOT use external image URLs or <script>.`,
      });
      const rawText = String(svgResp.text || '').trim().replace(/^```(?:svg|xml)?\s*/i, '').replace(/```$/i, '').trim();
      const svgStart = rawText.search(/<svg\b/i);
      const svgEnd = rawText.toLowerCase().lastIndexOf('</svg>');
      const extractedSvg = svgStart !== -1 && svgEnd > svgStart ? rawText.slice(svgStart, svgEnd + 6) : '';
      const hasUnsafeSvgConstruct =
        !extractedSvg ||
        extractedSvg.length > 180_000 ||
        /<\s*(script|foreignobject|iframe|object|embed|applet|link|meta|base|animate|set)\b/i.test(extractedSvg) ||
        /\son[a-z]+\s*=/i.test(extractedSvg) ||
        /(?:javascript|vbscript|data\s*:\s*text\/html|https?:\/\/)/i.test(extractedSvg);
      if (extractedSvg && !hasUnsafeSvgConstruct) {
        const b64 = Buffer.from(extractedSvg, 'utf8').toString('base64');
        return {
          imageUrl: `data:image/svg+xml;base64,${b64}`,
          format: 'vector-fallback',
          mode: 'ai-vector-fallback',
          provider: 'Vector Concept Engine',
          statusMessage: 'Rendered custom vector concept illustration.',
        };
      }
    } catch (vecErr: any) {
      markQuotaExhausted(vecErr);
    }
  }

  return {
    imageUrl: buildDeterministicConceptSvg(rawPrompt),
    format: 'vector-fallback',
    mode: 'offline-vector-fallback',
    provider: 'Studio Concept Board',
    statusMessage: 'Free GPU workers were busy so a studio concept card was rendered. Try again in a moment for fresh AI artwork.',
  };
}

async function generateViaAiHorde(
  rawPrompt: string,
  style: VisualStylePresetServer,
  aspectRatio: VisualAspectRatioServer,
  job?: InternalImageJob,
  maxWaitSecOverride?: number
): Promise<ImageJobResultPayload | null> {
  if (!runtimeAiImageConfig.aiHordeEnabled) return null;

  const { styledPrompt, negativePrompt } = buildStyledPrompt(rawPrompt, style);
  const apiKey = runtimeAiImageConfig.aiHordeApiKey || '0000000000';
  const dims = ASPECT_RATIO_DIMS[aspectRatio];
  const styleSpec = STYLE_PRESET_MAP[style];
  const activeModels = await getActiveAiHordeModels();

  let candidateModels = styleSpec.preferredModels.filter((m) => activeModels.size === 0 || activeModels.has(m));
  if (candidateModels.length === 0) {
    candidateModels = ['Deliberate', "ICBINP - I Can't Believe It's Not Photography", 'stable_diffusion'];
  }

  const submitHorde = async (width: number, height: number, steps: number, models: string[]) => {
    const payload = {
      prompt: negativePrompt ? `${styledPrompt} ### ${negativePrompt}` : styledPrompt,
      params: {
        sampler_name: 'k_euler_a',
        cfg_scale: 7,
        width,
        height,
        steps,
        karras: true,
        n: 1,
      },
      models,
      nsfw: false,
      censor_nsfw: true,
      r2: true,
      shared: false,
    };

    const resp = await fetch('https://aihorde.net/api/v2/generate/async', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
        'Client-Agent': 'LiddyVisionStudio:1.0:rupk03793@gmail.com',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const json: any = await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, json };
  };

  if (job) {
    job.provider = 'AI Horde Free GPUs';
    job.model = candidateModels[0];
    job.stageLabel = 'Dispatching prompt to free community GPU workers...';
    job.progressPercent = 18;
  }

  let submission = await submitHorde(dims.hordeW, dims.hordeH, 24, candidateModels);
  if (!submission.ok && (submission.status === 403 || submission.status === 400)) {
    // Automatic anonymous budget step-down so zero-signup requests succeed cleanly
    submission = await submitHorde(dims.safeW, dims.safeH, 20, ['Deliberate', "ICBINP - I Can't Believe It's Not Photography", 'Dreamshaper', 'stable_diffusion']);
  }

  if (!submission.ok || !submission.json?.id) {
    const msg = submission.json?.message || `AI Horde dispatch returned HTTP ${submission.status}`;
    recordFailure('warning', 'AI', 'AI Horde GPU Dispatch', submission.status || 502, msg);
    return null;
  }

  const hordeId = String(submission.json.id);
  if (job) {
    job.hordeId = hordeId;
    job.status = 'queued';
    job.stageLabel = 'Waiting for available AI Horde GPU worker...';
    job.progressPercent = 28;
  }

  const timeoutMs = (maxWaitSecOverride || runtimeAiImageConfig.queueTimeoutSec || 45) * 1000;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (job && (job.cancelled || job.forceFallback)) {
      await cancelAiHordeJob(hordeId, apiKey);
      return null;
    }

    await new Promise((r) => setTimeout(r, 2000));

    if (job && (job.cancelled || job.forceFallback)) {
      await cancelAiHordeJob(hordeId, apiKey);
      return null;
    }

    try {
      const checkResp = await fetch(`https://aihorde.net/api/v2/generate/status/${encodeURIComponent(hordeId)}`, {
        headers: { 'Client-Agent': 'LiddyVisionStudio:1.0:rupk03793@gmail.com' },
        signal: AbortSignal.timeout(7000),
      });
      if (!checkResp.ok) continue;
      const checkJson: any = await checkResp.json().catch(() => ({}));

      if (job) {
        const qPos = Number.isFinite(checkJson?.queue_position) ? Number(checkJson.queue_position) : null;
        const waitSec = Number.isFinite(checkJson?.wait_time) ? Number(checkJson.wait_time) : null;
        const processingCount = Number(checkJson?.processing || 0);
        job.queuePosition = qPos;
        job.waitTimeSec = waitSec;
        if (processingCount > 0) {
          job.status = 'processing';
          job.stageLabel = 'Worker GPU is rendering your concept...';
          job.progressPercent = Math.min(88, Math.max(job.progressPercent, 68));
        } else if (qPos !== null && qPos > 0) {
          job.status = 'queued';
          job.stageLabel = `In free GPU queue (#${qPos})${waitSec !== null ? ` · est. ~${waitSec}s` : ''}`;
          job.progressPercent = Math.min(64, Math.max(30, job.progressPercent + 6));
        } else {
          job.status = 'processing';
          job.stageLabel = 'Preparing diffusion artwork on worker GPU...';
          job.progressPercent = Math.min(78, job.progressPercent + 8);
        }
      }

      if (checkJson?.faulted || !checkJson?.is_possible) {
        recordFailure('warning', 'AI', 'AI Horde GPU Worker', 502, checkJson?.faulted ? 'AI Horde generation faulted' : 'No matching worker online');
        await cancelAiHordeJob(hordeId, apiKey);
        return null;
      }

      if (checkJson?.done && Array.isArray(checkJson?.generations) && checkJson.generations.length > 0) {
        const gen = checkJson.generations[0];
        const imgValue = String(gen?.img || '');
        const usedModel = String(gen?.model || candidateModels[0] || 'AI Diffusion');
        if (job) {
          job.model = usedModel;
          job.stageLabel = 'Downloading finished artwork...';
          job.progressPercent = 94;
        }

        if (imgValue.startsWith('http://') || imgValue.startsWith('https://')) {
          const dataUrl = await fetchImageUrlAsDataUrl(imgValue, 12000);
          if (dataUrl) {
            return {
              imageUrl: dataUrl,
              format: 'raster',
              mode: 'ai-raster',
              provider: 'AI Horde Free GPUs',
              model: usedModel,
              statusMessage: `Generated bespoke AI artwork via ${usedModel}.`,
            };
          }
        } else if (imgValue.length > 200) {
          const cleanData = imgValue.startsWith('data:') ? imgValue : `data:image/webp;base64,${imgValue}`;
          return {
            imageUrl: cleanData,
            format: 'raster',
            mode: 'ai-raster',
            provider: 'AI Horde Free GPUs',
            model: usedModel,
            statusMessage: `Generated bespoke AI artwork via ${usedModel}.`,
          };
        }
        return null;
      }
    } catch {}
  }

  // Timed out waiting in free GPU queue
  await cancelAiHordeJob(hordeId, apiKey);
  recordFailure('warning', 'AI', 'AI Horde Queue Timeout', 504, `Queue exceeded ${Math.round(timeoutMs / 1000)}s; switched to fast visual match.`);
  return null;
}

async function executeImagePipeline(job: InternalImageJob) {
  const { styledPrompt } = buildStyledPrompt(job.prompt, job.style);
  const hasGeminiKey = Boolean(process.env.API_KEY || process.env.GEMINI_API_KEY);

  try {
    // Tier 0: Gemini Image Model if a billed key exists and is active
    if (hasGeminiKey && !shouldSkipGeminiCall()) {
      job.provider = 'Gemini Image Engine';
      job.model = 'gemini-3.1-flash-lite-image';
      job.stageLabel = 'Rendering with Gemini Image Engine...';
      job.progressPercent = 35;
      try {
        const ai = getAiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite-image',
          contents: { parts: [{ text: styledPrompt }] },
          config: { imageConfig: { aspectRatio: ASPECT_RATIO_DIMS[job.aspectRatio].geminiRatio } },
        });
        for (const part of response.candidates?.[0]?.content?.parts || []) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType || 'image/png';
            job.result = {
              imageUrl: `data:${mime};base64,${part.inlineData.data}`,
              format: 'raster',
              mode: 'ai-raster',
              provider: 'Gemini Image Engine',
              model: 'gemini-3.1-flash-lite-image',
              statusMessage: 'Generated with Gemini Image Engine.',
            };
            job.status = 'completed';
            job.progressPercent = 100;
            job.stageLabel = 'Completed';
            return;
          }
        }
      } catch (err: any) {
        markQuotaExhausted(err);
      }
    }

    if (job.cancelled) return;

    // Tier 1A: Optional Free Admin Cloudflare Workers AI (FLUX.1-schnell)
    if (!job.forceFallback && runtimeAiImageConfig.cloudflareEnabled && runtimeAiImageConfig.cloudflareAccountId && runtimeAiImageConfig.cloudflareApiToken) {
      job.provider = 'Cloudflare Workers AI';
      job.model = 'FLUX.1-schnell';
      job.status = 'processing';
      job.stageLabel = 'Generating in high speed via Cloudflare FLUX.1-schnell...';
      job.progressPercent = 45;
      const cfResult = await generateViaCloudflareFlux(styledPrompt, job.aspectRatio);
      if (cfResult) {
        job.result = cfResult;
        job.status = 'completed';
        job.progressPercent = 100;
        job.stageLabel = 'Completed';
        return;
      }
    }

    if (job.cancelled) return;

    // Tier 1B: Optional Free Admin Hugging Face Inference (FLUX.1-schnell)
    if (!job.forceFallback && runtimeAiImageConfig.huggingfaceEnabled && runtimeAiImageConfig.huggingfaceToken) {
      job.provider = 'Hugging Face Inference';
      job.model = 'FLUX.1-schnell';
      job.status = 'processing';
      job.stageLabel = 'Generating artwork via Hugging Face FLUX.1-schnell...';
      job.progressPercent = 50;
      const hfResult = await generateViaHuggingFaceFlux(styledPrompt, job.aspectRatio);
      if (hfResult) {
        job.result = hfResult;
        job.status = 'completed';
        job.progressPercent = 100;
        job.stageLabel = 'Completed';
        return;
      }
    }

    if (job.cancelled) return;

    // Tier 2: Zero-Signup Default AI Horde Free Crowd GPUs
    if (!job.forceFallback && runtimeAiImageConfig.aiHordeEnabled) {
      const hordeResult = await generateViaAiHorde(job.prompt, job.style, job.aspectRatio, job);
      if (job.cancelled) return;
      if (hordeResult) {
        job.result = hordeResult;
        job.status = 'completed';
        job.progressPercent = 100;
        job.stageLabel = 'Completed';
        return;
      }
    }

    if (job.cancelled || (job.status as InternalImageJob['status']) === 'completed') return;

    // Tier 3: Fast High-Res Visual Match & Vector Fallback
    const fallbackResult = await runFastMatchFallback(job.prompt, job.style, job);
    if (job.cancelled || (job.status as InternalImageJob['status']) === 'completed') return;
    job.result = fallbackResult;
    job.status = 'completed';
    job.progressPercent = 100;
    job.stageLabel = 'Completed';
  } catch (err: any) {
    if (job.cancelled || (job.status as InternalImageJob['status']) === 'completed') return;
    const emergencyResult = await runFastMatchFallback(job.prompt, job.style, job);
    if (job.cancelled || (job.status as InternalImageJob['status']) === 'completed') return;
    job.result = emergencyResult;
    job.status = 'completed';
    job.progressPercent = 100;
    job.stageLabel = 'Completed';
    recordFailure('warning', 'AI', 'Image Pipeline Fallback', 502, String(err?.message || err));
  }
}

app.post('/api/gemini/image-jobs', (req, res) => {
  const { prompt, style, aspectRatio } = req.body || {};
  if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Please describe the visual you want to create.' });
  }

  pruneOldImageJobs();
  const cleanPrompt = prompt.trim().slice(0, 800);
  const normStyle = normalizeStylePreset(style);
  const normRatio = normalizeAspectRatio(aspectRatio);
  const jobId = cryptoSecureId('imgjob_', 5);

  const job: InternalImageJob = {
    jobId,
    prompt: cleanPrompt,
    style: normStyle,
    aspectRatio: normRatio,
    status: 'queued',
    provider: runtimeAiImageConfig.cloudflareEnabled && runtimeAiImageConfig.cloudflareApiToken
      ? 'Cloudflare Workers AI'
      : runtimeAiImageConfig.huggingfaceEnabled && runtimeAiImageConfig.huggingfaceToken
      ? 'Hugging Face Inference'
      : 'AI Horde Free GPUs',
    stageLabel: 'Preparing creative pipeline...',
    queuePosition: null,
    waitTimeSec: null,
    progressPercent: 8,
    createdAtMs: Date.now(),
    cancelled: false,
    forceFallback: false,
  };

  runtimeImageJobs.set(jobId, job);
  void executeImagePipeline(job);
  res.json(serializeImageJob(job));
});

const VALID_IMAGE_JOB_ID_REGEX = /^imgjob_[a-z0-9_]{6,48}$/i;

app.get('/api/gemini/image-jobs/:jobId', (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (!VALID_IMAGE_JOB_ID_REGEX.test(jobId)) {
    return res.status(400).json({ error: 'Invalid image job identifier.' });
  }
  const job = runtimeImageJobs.get(jobId);
  if (!job) {
    return res.status(404).json({ error: 'Image render job not found or expired.' });
  }
  res.json(serializeImageJob(job));
});

app.post('/api/gemini/image-jobs/:jobId/fallback', async (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (!VALID_IMAGE_JOB_ID_REGEX.test(jobId)) {
    return res.status(400).json({ error: 'Invalid image job identifier.' });
  }
  const job = runtimeImageJobs.get(jobId);
  if (!job) {
    return res.status(404).json({ error: 'Image render job not found or expired.' });
  }
  if (job.status === 'completed' || job.status === 'cancelled') {
    return res.json(serializeImageJob(job));
  }
  job.forceFallback = true;
  if (job.hordeId) {
    void cancelAiHordeJob(job.hordeId, runtimeAiImageConfig.aiHordeApiKey || '0000000000');
  }
  job.result = await runFastMatchFallback(job.prompt, job.style, job);
  job.status = 'completed';
  job.progressPercent = 100;
  job.stageLabel = 'Completed';
  res.json(serializeImageJob(job));
});

app.delete('/api/gemini/image-jobs/:jobId', (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (!VALID_IMAGE_JOB_ID_REGEX.test(jobId)) {
    return res.status(400).json({ error: 'Invalid image job identifier.' });
  }
  const job = runtimeImageJobs.get(jobId);
  if (job) {
    job.cancelled = true;
    job.status = 'cancelled';
    if (job.hordeId) {
      void cancelAiHordeJob(job.hordeId, runtimeAiImageConfig.aiHordeApiKey || '0000000000');
    }
  }
  res.json({ ok: true });
});

app.post('/api/gemini/generate-image', async (req, res) => {
  const { prompt, style, aspectRatio } = req.body || {};
  if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Please describe the visual you want to create.' });
  }

  const cleanPrompt = prompt.trim().slice(0, 800);
  const normStyle = normalizeStylePreset(style);
  const normRatio = normalizeAspectRatio(aspectRatio);
  const { styledPrompt } = buildStyledPrompt(cleanPrompt, normStyle);
  const hasKey = Boolean(process.env.API_KEY || process.env.GEMINI_API_KEY);

  // Tier 1: Gemini 3.1 Image Model (when billed API key & quota available)
  if (hasKey && !shouldSkipGeminiCall()) {
    try {
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: { parts: [{ text: styledPrompt }] },
        config: { imageConfig: { aspectRatio: ASPECT_RATIO_DIMS[normRatio].geminiRatio } },
      });

      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || 'image/png';
          return res.json({
            imageUrl: `data:${mime};base64,${part.inlineData.data}`,
            format: 'raster',
            mode: 'ai-raster',
            provider: 'Gemini Image Engine',
            statusMessage: 'Image generated cleanly.',
          });
        }
      }
    } catch (err: any) {
      markQuotaExhausted(err);
      recordFailure('warning', 'AI', 'POST /api/gemini/generate-image (raster)', Number(err?.status || 502), String(err?.message || err));
    }
  }

  // Tier 2A & 2B: Fast Free Admin FLUX Keys
  const cfRes = await generateViaCloudflareFlux(styledPrompt, normRatio);
  if (cfRes) return res.json(cfRes);

  const hfRes = await generateViaHuggingFaceFlux(styledPrompt, normRatio);
  if (hfRes) return res.json(hfRes);

  // Tier 3: AI Horde Free Crowd GPUs (25s synchronous cap before falling back)
  const hordeRes = await generateViaAiHorde(cleanPrompt, normStyle, normRatio, undefined, 25);
  if (hordeRes) return res.json(hordeRes);

  // Tier 4: Openverse / Wikimedia / SVG Fast Fallback
  const fallbackRes = await runFastMatchFallback(cleanPrompt, normStyle);
  return res.json(fallbackRes);
});

// ==========================================
// 3B. FINANCIAL GOAL IMAGE EDITOR (AI PROMPT EDIT)
// ==========================================
app.post('/api/gemini/edit-image', async (req, res) => {
  const { imageDataUrl, instruction, aspectRatio } = req.body || {};
  const cleanInstruction = String(instruction || '').trim().slice(0, 600);
  if (!imageDataUrl || typeof imageDataUrl !== 'string') {
    return res.status(400).json({ error: 'Missing source image to edit.' });
  }
  if (!cleanInstruction) {
    return res.status(400).json({ error: 'Enter an AI edit instruction first.' });
  }

  const normRatio = normalizeAspectRatio(aspectRatio);
  let resolvedDataUrl = imageDataUrl.trim();
  if (/^https?:\/\//i.test(resolvedDataUrl)) {
    let parsedImageUrl: URL;
    try {
      parsedImageUrl = new URL(resolvedDataUrl);
    } catch {
      return res.status(400).json({ error: 'Invalid source image URL.' });
    }
    if (parsedImageUrl.protocol !== 'https:') {
      return res.status(400).json({ error: 'External image URLs must use HTTPS.' });
    }
    const isSafeHost = await resolveAndValidatePublicHost(parsedImageUrl.hostname);
    if (!isSafeHost) {
      return res.status(400).json({ error: 'Localhost, private IP, and internal metadata image URLs are blocked.' });
    }
    const converted = await fetchImageUrlAsDataUrl(parsedImageUrl.toString(), 10000);
    if (!converted) {
      return res.status(400).json({ error: 'Unable to fetch the provided HTTPS image cleanly.' });
    }
    resolvedDataUrl = converted;
  }

  const dataMatch = resolvedDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  const hasKey = Boolean(process.env.API_KEY || process.env.GEMINI_API_KEY);

  if (dataMatch && !dataMatch[1].includes('svg') && hasKey && !shouldSkipGeminiCall()) {
    try {
      const mimeType = dataMatch[1];
      const base64Data = dataMatch[2];
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [
            { inlineData: { data: base64Data, mimeType } },
            {
              text: `Edit this financial goal visual per the user instruction while maintaining realistic clarity, composition, and aspirational personal wealth quality: ${cleanInstruction}`,
            },
          ],
        },
        config: {
          imageConfig: { aspectRatio: ASPECT_RATIO_DIMS[normRatio].geminiRatio },
        },
      });

      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData?.data) {
          const outMime = part.inlineData.mimeType || 'image/png';
          return res.json({
            imageUrl: `data:${outMime};base64,${part.inlineData.data}`,
            format: 'raster',
            mode: 'ai-raster',
            provider: 'Gemini Image Editor',
            statusMessage: 'Edited financial goal visual with AI.',
          });
        }
      }
    } catch (err: any) {
      markQuotaExhausted(err);
      recordFailure('warning', 'AI', 'POST /api/gemini/edit-image', Number(err?.status || 502), String(err?.message || err));
    }
  }

  // Fallback to admin-configured Cloudflare / HF FLUX regeneration when Gemini image key lacks quota
  const fallbackPrompt = `Financial goal milestone scene, ${cleanInstruction}, warm architectural natural light, photorealistic editorial quality`;
  const cfRes = await generateViaCloudflareFlux(fallbackPrompt, normRatio);
  if (cfRes) return res.json(cfRes);

  const hfRes = await generateViaHuggingFaceFlux(fallbackPrompt, normRatio);
  if (hfRes) return res.json(hfRes);

  const hordeRes = await generateViaAiHorde(fallbackPrompt, 'photorealistic', normRatio, undefined, 25);
  if (hordeRes) return res.json(hordeRes);

  return res.status(503).json({
    error: 'AI prompt image editing requires an active Gemini Image quota or FLUX engine. Use Manual Canvas Controls to add goal titles, filters, crop & frames instantly.',
  });
});

// ==========================================
// 4. ENHANCE FINANCIAL VISUAL PROMPT
// ==========================================
const STYLE_ENHANCEMENTS: Record<VisualStylePresetServer, string> = {
  auto: 'framed as an aspirational personal financial goal milestone, bathed in natural balanced lighting with crisp composition',
  photorealistic: 'shot on a 35mm lens capturing a real-world wealth milestone in warm natural golden light with true-to-life detail',
  cinematic: 'framed as an atmospheric wide cinema still symbolizing financial freedom, dramatic rim lighting and rich color grading',
  editorial_3d: 'presented as a minimalist matte architectural 3D studio financial milestone diorama with crisp tactile geometry',
  illustration: 'illustrated in refined editorial gouache portraying a concrete financial savings milestone with curated palette',
  watercolor: 'painted in expressive fine art watercolor washes celebrating a long-term wealth goal on textured cotton paper',
};

app.post('/api/gemini/enhance-prompt', async (req, res) => {
  const rawPrompt = String(req.body?.rawPrompt || '').trim();
  const style = normalizeStylePreset(req.body?.style);
  if (!rawPrompt) {
    return res.status(400).json({ error: 'Missing rawPrompt' });
  }

  if (!shouldSkipGeminiCall()) {
    try {
      const ai = getAiClient();
      const response = await generateWithHydrogenFailover(ai, {
        contents: `Rewrite and enrich this financial goal, wealth milestone, or finance-focused concept into one vivid, specific 1-sentence visual prompt tailored to a "${STYLE_PRESET_MAP[style].label}" aesthetic. Ground the scene in tangible personal finance, wealth, home/retirement, business growth, or savings milestones while preserving the user's core subject: "${rawPrompt}". Return ONLY the improved prompt sentence.`,
        config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
      });

      const out = response.text?.trim();
      if (out) return res.json({ text: out });
    } catch (err: any) {
      markQuotaExhausted(err);
    }
  }

  // Clean zero-key offline financial visual enrichment that preserves the user's exact subject
  const cleanSubject = rawPrompt.replace(/[.!?]+$/, '');
  const enriched = `${cleanSubject}, ${STYLE_ENHANCEMENTS[style]}`;
  res.json({ text: enriched });
});

// ==========================================
// 5. AUTONOMOUS FINANCIAL AUTOMATION
// ==========================================
app.post('/api/gemini/automation', async (req, res) => {
  if (shouldSkipGeminiCall()) {
    return res.status(503).json({ error: 'Financial automation engine temporarily unavailable or on quota cooldown.' });
  }

  try {
    const { taskType, financialContext } = req.body;
    const ai = getAiClient();
    const promptMap: Record<string, string> = {
      balance_sheet: "Generate a comprehensive, professional Balance Sheet (Assets, Liabilities, Equity) formatted with clean markdown tables and financial commentary.",
      cash_flow_audit: "Perform an autonomous Cash Flow Audit analyzing operating, investing, and financing cash flows with actionable liquidity recommendations.",
      tax_optimization: "Formulate a strategic Tax Optimization report identifying allowable deductions, retirement account harvesting, and tax-loss opportunities.",
      ratios_analysis: "Calculate key financial ratios (Current Ratio, Debt-to-Equity, Net Margin, Savings Rate) with benchmarks and a strategic health score."
    };

    const taskPrompt = promptMap[taskType] || "Provide an in-depth financial advisory report.";
    const response = await generateWithHydrogenFailover(ai, {
      contents: `${taskPrompt}\nNEVER output asterisks (*), markdown hashtags (#), or product watermarks.\nContext: ${financialContext || 'Standard portfolio records'}`,
      config: {
        tools: [{ googleSearch: {} }]
      }
    });

    res.json({ text: sanitizeGeneratedProse(response.text || 'Report compilation completed.') });
  } catch (err: any) {
    markQuotaExhausted(err);
    res.status(isQuotaError(err) ? 429 : 502).json({ error: err?.message || 'Automation request failed.' });
  }
});

// ==========================================
// 6. TEXT-TO-SPEECH (TTS)
// ==========================================
app.post('/api/gemini/tts', async (req, res) => {
  const { text } = req.body;
  if (!text) {
    return res.status(400).json({ error: 'Missing text' });
  }

  if (shouldSkipGeminiCall()) {
    return res.status(200).json({ audioBase64: null });
  }

  try {
    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      return res.json({ audioBase64: base64Audio });
    }
    res.status(200).json({ audioBase64: null });
  } catch (err: any) {
    markQuotaExhausted(err);
    res.status(200).json({ audioBase64: null });
  }
});

// ==========================================
// 6B. VOICE MEMO AUDIO-ONLY BRIEFING FALLBACK
// ==========================================
app.post('/api/gemini/voice-memo', async (req, res) => {
  if (shouldSkipGeminiCall()) {
    return res.status(503).json({ error: 'Voice briefing service is temporarily unavailable or on quota cooldown.' });
  }

  try {
    const { audioBase64, mimeType, mode } = req.body;
    if (!audioBase64) {
      return res.status(400).json({ error: 'Missing recorded audio payload.' });
    }

    const ai = getAiClient();
    const modePromptMap: Record<string, string> = {
      brief: 'Focus on crisp personal finance & daily money clarity for everyone: spending habits, savings goals, investments, and smart budgeting.',
      cashflow: 'Focus on household & personal cashflow, bill due dates, monthly spending categories, and practical savings adjustments.',
      market: 'Focus on live equity markets, stock portfolio health, interest rates, and global financial news.',
    };

    const analysis = await generateWithHydrogenFailover(ai, {
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: String(mimeType || 'audio/mp3'),
              data: audioBase64,
            },
          },
          {
            text: `You are Liddy Voice Studio, an executive financial strategist. ${
              modePromptMap[String(mode || 'brief')] || modePromptMap.brief
            } Respond in natural spoken prose (3-4 concise sentences, no markdown, no bullets).`,
          },
        ],
      },
    });

    const spokenReply = analysis.text?.trim() || 'Your cashflow studio is ready. Focus on collecting pending client invoices and setting aside your tax reserve.';

    const ttsResponse = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [{ parts: [{ text: spokenReply }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Zephyr' },
          },
        },
      },
    });

    const replyAudioBase64 = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || null;
    if (!replyAudioBase64) {
      return res.status(502).json({ error: 'Could not synthesize spoken audio response.' });
    }

    // Pure audio-only studio response: no text transcript returned to client
    return res.json({ audioBase64: replyAudioBase64 });
  } catch (err: any) {
    markQuotaExhausted(err);
    return res.status(isQuotaError(err) ? 429 : 502).json({
      error: err?.message || 'Unable to process voice memo audio.',
    });
  }
});

// ==========================================
// 7. LIVE MARKET NEWS WIRE (REAL RSS + GEMINI)
// ==========================================
app.get('/api/gemini/market-news', async (_req, res) => {
  try {
    // Always prioritize fresh real-time RSS feeds first
    const rssNews = await fetchLiveRssNews();
    if (rssNews.length > 0) {
      liveMarketState.news = rssNews;
      lastNewsFetchAt = Date.now();
      return res.json({ news: rssNews });
    }

    // Fallback to Gemini Google Search grounding if RSS unreachable
    if (!shouldSkipGeminiCall()) {
      const ai = getAiClient();
      const currentDate = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const livePrompt = `Retrieve 6 breaking, factual global financial news stories for today (${currentDate}). Return ONLY raw JSON with key "news": array of objects having title, source, summary, category, timeAgo, url, impact ("HIGH"|"MEDIUM"|"MACRO"), sentiment ("BULLISH"|"BEARISH"|"NEUTRAL").`;

      const response = await generateWithHydrogenFailover(ai, {
        contents: livePrompt,
        config: { tools: [{ googleSearch: {} }] },
      });

      const rawText = response.text?.trim() || '';
      if (rawText) {
        const cleanJson = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleanJson);
        if (Array.isArray(parsed.news) && parsed.news.length > 0) {
          liveMarketState.news = parsed.news;
          return res.json({ news: parsed.news });
        }
      }
    }

    res.json({ news: liveMarketState.news });
  } catch (err: any) {
    markQuotaExhausted(err);
    res.json({ news: liveMarketState.news });
  }
});

// ==========================================
// 8. FINANCIAL NEWS SEARCH (LIVE YAHOO NEWS + GEMINI)
// ==========================================
app.post('/api/gemini/search-news', async (req, res) => {
  const { query } = req.body;
  if (!query) {
    return res.json({ news: [] });
  }

  try {
    // Primary live publisher wire search
    const yahooNews = await fetchYahooNewsSearch(String(query));
    if (yahooNews.length > 0) {
      return res.json({ news: yahooNews });
    }

    if (!shouldSkipGeminiCall()) {
      const ai = getAiClient();
      const response = await generateWithHydrogenFailover(ai, {
        contents: `Find 4 latest authentic financial news articles about: "${query}". Return ONLY raw JSON with key 'news' (array of objects with title, source, summary, url, category, timeAgo, sentiment). Do not output markdown code blocks.`,
        config: { tools: [{ googleSearch: {} }] },
      });

      const rawText = response.text?.trim() || '';
      if (rawText) {
        const cleanJson = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleanJson);
        if (Array.isArray(parsed.news) && parsed.news.length > 0) {
          return res.json({ news: parsed.news });
        }
      }
    }

    const qLower = String(query).toLowerCase();
    const filtered = liveMarketState.news.filter(n =>
      n.title.toLowerCase().includes(qLower) || n.summary.toLowerCase().includes(qLower)
    );
    res.json({ news: filtered });
  } catch (err: any) {
    markQuotaExhausted(err);
    res.json({ news: [] });
  }
});

// ==========================================
// 9. REAL-TIME COMPANY TICKER LOOKUP
// ==========================================
app.post('/api/gemini/search-ticker', async (req, res) => {
  const { query } = req.body;
  if (!query) {
    return res.status(400).json({ error: 'Missing query' });
  }

  try {
    const resolved = await resolveAndSubscribeTicker(String(query));
    if (resolved) {
      return res.json(resolved);
    }

    if (!shouldSkipGeminiCall()) {
      const ai = getAiClient();
      const response = await generateWithHydrogenFailover(ai, {
        contents: `Look up verified live financial market data for public company or ticker symbol: "${query}".
Return a single JSON object with fields: ticker, name, exchange ("NYSE / NASDAQ" | "NSE / BSE" | "LSE / Euronext" | "TSE / HKEX"), sector, marketCap, price, change, isPositive (boolean), volume, peRatio, week52High, week52Low, headquarters, ceo, description, investorUrl, dividendYield.
Only return raw JSON without markdown code blocks.`,
        config: { tools: [{ googleSearch: {} }] },
      });

      const rawText = response.text?.trim() || '';
      if (rawText) {
        const cleanJson = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleanJson);
        if (parsed && parsed.ticker && parsed.name) {
          return res.json({
            ticker: String(parsed.ticker).toUpperCase(),
            name: parsed.name,
            exchange: parsed.exchange || 'NYSE / NASDAQ',
            sector: parsed.sector || 'Equities',
            marketCap: parsed.marketCap || '—',
            price: parsed.price || '—',
            change: parsed.change || '0.00%',
            isPositive: typeof parsed.isPositive === 'boolean' ? parsed.isPositive : !String(parsed.change).startsWith('-'),
            volume: parsed.volume || '—',
            peRatio: parsed.peRatio || '—',
            week52High: parsed.week52High || '—',
            week52Low: parsed.week52Low || '—',
            headquarters: parsed.headquarters || '',
            ceo: parsed.ceo || '',
            description: parsed.description || '',
            investorUrl: parsed.investorUrl || `https://www.google.com/finance/quote/${parsed.ticker}`,
            dividendYield: parsed.dividendYield || '—',
          });
        }
      }
    }

    res.json(null);
  } catch (err: any) {
    markQuotaExhausted(err);
    res.json(null);
  }
});

// ==========================================
// 10. DIGITAL INVOICE GENERATION
// ==========================================
app.post('/api/gemini/generate-invoice', async (req, res) => {
  if (shouldSkipGeminiCall()) {
    return res.status(503).json({ error: 'Invoice AI drafting service temporarily unavailable or on quota cooldown.' });
  }

  try {
    const { prompt, preferredIndustry } = req.body;
    const ai = getAiClient();
    const today = new Date().toISOString().split('T')[0];
    const systemPrompt = `You are an expert digital accountant and billing architect.
Convert the user's natural language request into a clean, complete, structured invoice object.
Default date is today (${today}). Auto-generate a professional invoiceNumber (e.g., INV-${new Date().getFullYear()}-${crypto.randomInt(1000, 10000)}).
Determine or respect the industry: 'RETAIL' | 'TECH' | 'DINING' | 'HEALTHCARE' | 'SERVICES'.
Preferred industry if provided: ${preferredIndustry || 'SERVICES'}.
For items, accurately calculate total = (quantity * unitPrice) * (1 - (discountPercent || 0)/100) * (1 + (taxPercent || 0)/100).
Also calculate grand totals: subtotal, taxTotal, discountTotal, grandTotal.
Return ONLY clean JSON without markdown code fences.`;

    const response = await generateWithHydrogenFailover(ai, {
      contents: [
        { text: systemPrompt },
        { text: `User request to generate bill/invoice:\n"${prompt}"` }
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            invoiceNumber: { type: Type.STRING },
            date: { type: Type.STRING },
            dueDate: { type: Type.STRING },
            senderName: { type: Type.STRING },
            senderDetails: { type: Type.STRING },
            clientName: { type: Type.STRING },
            clientDetails: { type: Type.STRING },
            industry: { type: Type.STRING },
            currency: { type: Type.STRING },
            notes: { type: Type.STRING },
            upiId: { type: Type.STRING },
            payeeName: { type: Type.STRING },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  description: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                  unitPrice: { type: Type.NUMBER },
                  discountPercent: { type: Type.NUMBER },
                  taxPercent: { type: Type.NUMBER },
                  total: { type: Type.NUMBER }
                },
                required: ['description', 'quantity', 'unitPrice', 'total']
              }
            },
            subtotal: { type: Type.NUMBER },
            taxTotal: { type: Type.NUMBER },
            discountTotal: { type: Type.NUMBER },
            grandTotal: { type: Type.NUMBER }
          },
          required: ['invoiceNumber', 'clientName', 'items', 'subtotal', 'grandTotal']
        }
      }
    });

    const raw = response.text?.trim() || '';
    if (raw) {
      const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
      return res.json(JSON.parse(clean));
    }
    res.json(null);
  } catch (err: any) {
    markQuotaExhausted(err);
    res.status(isQuotaError(err) ? 429 : 502).json({ error: err?.message || 'Invoice AI generation failed.' });
  }
});

// ==========================================
// 11. INVOICE AI AUDITING & POLISHING
// ==========================================
app.post('/api/gemini/perfect-invoice', async (req, res) => {
  if (shouldSkipGeminiCall()) {
    return res.status(503).json({ error: 'Invoice auditing service temporarily unavailable or on quota cooldown.' });
  }

  try {
    const { currentInvoice, instructions } = req.body;
    const ai = getAiClient();
    const systemPrompt = `You are a financial auditor and design specialist for digital bills.
Analyze the provided draft invoice, fix any grammar, enrich item descriptions to look professional and transparent, verify taxes and math, adjust tone to the specific industry (${currentInvoice?.industry || 'SERVICES'}), and provide polished notes and terms.
Additional user instruction: ${instructions || 'Polish line items, ensure proper categorization, and make the billing terms crisp and clear.'}
Return the updated invoice object as raw JSON.`;

    const response = await generateWithHydrogenFailover(ai, {
      contents: [
        { text: systemPrompt },
        { text: `Current Invoice JSON:\n${JSON.stringify(currentInvoice, null, 2)}` }
      ],
      config: {
        responseMimeType: 'application/json'
      }
    });

    const raw = response.text?.trim() || '';
    if (raw) {
      const clean = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
      return res.json(JSON.parse(clean));
    }
    res.json(null);
  } catch (err: any) {
    markQuotaExhausted(err);
    res.status(isQuotaError(err) ? 429 : 502).json({ error: err?.message || 'Invoice polishing failed.' });
  }
});

// ==========================================
// 12. WEBSOCKET SERVER FOR GEMINI LIVE API & MARKET STREAM
// ==========================================
const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
const marketWss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

const LIVE_VOICE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'navigate_to_view',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Switch the active workspace tab ONLY when the user explicitly asks to open, go to, show, or navigate to a view/tab (overview, expenses, invoices, scanner, markets, agent, vision, pricing, settings, profile).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        view: {
          type: Type.STRING,
          description: 'Target view id or alias (overview, expenses, invoices, scanner, markets, agent, vision, pricing, settings, profile).',
        },
      },
      required: ['view'],
    },
  },
  {
    name: 'open_stock_view',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Open the detailed stock modal inside World Markets for any company name or stock ticker symbol (e.g., AAPL, Apple, NVDA, Nvidia, TSLA, RELIANCE.NS) when the user explicitly asks to open, inspect, or view that stock.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: {
          type: Type.STRING,
          description: 'Stock ticker symbol or company name (e.g., AAPL, Apple, MSFT, NVDA, RELIANCE.NS).',
        },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'close_view',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Close an open modal/panel or exit Voice Mode cleanly back to the current workspace view.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: {
          type: Type.STRING,
          description: 'Optional target to close (voice, stock_modal, settings, profile, or current view).',
        },
      },
    },
  },
  {
    name: 'get_workspace_state',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Inspect current workspace state including active tab, theme mode, language, currency symbol, payment region, and counts.',
  },
  {
    name: 'list_supported_languages',
    behavior: Behavior.NON_BLOCKING,
    description:
      'List all supported workspace UI languages and codes so Liddy can switch languages accurately or inform the user.',
  },
  {
    name: 'update_workspace_settings',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Update workspace settings immediately by voice: theme mode (light, dark, system), UI language (by name or code like Hindi, Spanish, French, Arabic, Chinese, Japanese, English), currency symbol ($, ₹, €, £, ¥), or payment region (IN, INTL).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        themeMode: { type: Type.STRING, description: 'light | dark | system' },
        language: { type: Type.STRING, description: 'Language code or name e.g. en, hi, Hindi, es, Spanish, fr, French, ja.' },
        currencySymbol: { type: Type.STRING, description: 'Currency symbol e.g. $, ₹, €, £, ¥.' },
        paymentRegion: { type: Type.STRING, description: 'IN or INTL' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Settings tab.' },
      },
    },
  },
  {
    name: 'update_live_draft',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Show or update a real-time visual progress & draft card in Voice Mode while collecting options step-by-step or generating an invoice, presentation slide deck, mind map, or report.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: { type: Type.STRING, description: 'invoice | slides | mindmap | report | transaction' },
        status: { type: Type.STRING, description: 'collecting | generating | ready | cleared' },
        title: { type: Type.STRING, description: 'Short card title, e.g. "Drafting Invoice" or "Q4 Deck".' },
        stepLabel: { type: Type.STRING, description: 'Current step summary shown live on screen.' },
        fieldsJson: {
          type: Type.STRING,
          description: 'JSON object string of key-value fields gathered so far (e.g. {"Client":"Acme","Amount":"$1200","Theme":"Midnight"}).',
        },
        targetView: { type: Type.STRING, description: 'Optional view id for optional Open View button on the card.' },
      },
      required: ['kind', 'status'],
    },
  },
  {
    name: 'run_agent_prompt',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Run a deep financial report, ledger cleanse, balance sheet, cashflow audit, or custom research instruction. Runs cleanly in background without leaving the current screen unless openView is true.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: { type: Type.STRING, description: 'The complete task or report instruction for AI Agent.' },
        mode: { type: Type.STRING, description: 'Optional agent mode: agent | chat | web | ocr' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open the AI Agent tab.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'get_financial_summary',
    behavior: Behavior.NON_BLOCKING,
    description: 'Read live spending, income, net cashflow, top expense categories, and recent transactions from the workspace without switching tabs.',
  },
  {
    name: 'add_transaction',
    behavior: Behavior.NON_BLOCKING,
    description: 'Add an expense or income transaction to the workspace ledger without switching tabs unless openView is explicitly requested.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        merchant: { type: Type.STRING, description: 'Merchant or payee name.' },
        amount: { type: Type.NUMBER, description: 'Positive transaction amount.' },
        category: { type: Type.STRING, description: 'Category such as Food, Transport, Software, Utilities, Income.' },
        paymentMethod: { type: Type.STRING, description: 'Payment method e.g. CARD, UPI, PAYPAL, CASH.' },
        isRecurring: { type: Type.BOOLEAN, description: 'Whether it recurs monthly.' },
        date: { type: Type.STRING, description: 'Optional YYYY-MM-DD date.' },
        notes: { type: Type.STRING, description: 'Optional notes.' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Expenses tab.' },
      },
      required: ['merchant', 'amount', 'category'],
    },
  },
  {
    name: 'update_transaction',
    behavior: Behavior.NON_BLOCKING,
    description: 'Update an existing transaction merchant, amount, or category.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        idOrMerchant: { type: Type.STRING, description: 'Transaction ID or partial merchant name.' },
        merchant: { type: Type.STRING },
        amount: { type: Type.NUMBER },
        category: { type: Type.STRING },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Expenses tab.' },
      },
      required: ['idOrMerchant'],
    },
  },
  {
    name: 'create_invoice',
    behavior: Behavior.NON_BLOCKING,
    description: 'Finalize and issue a bill/invoice after gathering or confirming clientName, line item description, amount, and optional tax/due days. Keeps user on current view unless openView is true.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientName: { type: Type.STRING, description: 'Client or customer name.' },
        clientEmail: { type: Type.STRING, description: 'Optional client email.' },
        itemDescription: { type: Type.STRING, description: 'Line item service or product.' },
        amount: { type: Type.NUMBER, description: 'Unit price / total amount.' },
        quantity: { type: Type.NUMBER, description: 'Quantity, defaults to 1.' },
        taxRate: { type: Type.NUMBER, description: 'Optional tax rate percentage.' },
        dueDays: { type: Type.NUMBER, description: 'Due days from today, default 14.' },
        notes: { type: Type.STRING, description: 'Optional payment terms or notes.' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Invoices tab.' },
      },
      required: ['clientName', 'amount'],
    },
  },
  {
    name: 'get_billing_summary',
    behavior: Behavior.NON_BLOCKING,
    description: 'Read pending and paid bills/invoices summary from the workspace without switching tabs.',
  },
  {
    name: 'mark_invoice_paid',
    behavior: Behavior.NON_BLOCKING,
    description: 'Mark an unpaid invoice or client bill as paid.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        invoiceIdOrClient: { type: Type.STRING, description: 'Invoice ID, invoice number, or client name.' },
        paymentMethod: { type: Type.STRING, description: 'Payment method e.g. PAYPAL, UPI, CARD, CASH.' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Invoices tab.' },
      },
      required: ['invoiceIdOrClient'],
    },
  },
  {
    name: 'get_stock_price',
    behavior: Behavior.NON_BLOCKING,
    description: 'Look up the live market quote, price change, and currency for any stock ticker symbol or company name.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: { type: Type.STRING, description: 'Ticker symbol or company name, e.g. AAPL, MSFT, NVDA, TSLA, RELIANCE.NS.' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'get_portfolio_summary',
    behavior: Behavior.NON_BLOCKING,
    description: 'Inspect current stock holdings, portfolio total value, gain/loss, and watchlist symbols.',
  },
  {
    name: 'update_stock_holding',
    behavior: Behavior.NON_BLOCKING,
    description: 'Add or update a stock holding in the user portfolio (shares, avgPrice, currentPrice).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: { type: Type.STRING, description: 'Ticker symbol e.g. AAPL, NVDA.' },
        shares: { type: Type.NUMBER, description: 'Share quantity.' },
        avgPrice: { type: Type.NUMBER, description: 'Average buy price per share.' },
        currentPrice: { type: Type.NUMBER, description: 'Optional current market price per share.' },
        name: { type: Type.STRING, description: 'Optional company display name.' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Markets tab.' },
      },
      required: ['symbol', 'shares'],
    },
  },
  {
    name: 'manage_watchlist',
    behavior: Behavior.NON_BLOCKING,
    description: 'Add or remove a ticker symbol from the market watchlist.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        symbol: { type: Type.STRING, description: 'Ticker symbol.' },
        action: { type: Type.STRING, description: 'add or remove' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Markets tab.' },
      },
      required: ['symbol', 'action'],
    },
  },
  {
    name: 'create_vision_mindmap',
    behavior: Behavior.NON_BLOCKING,
    description: 'Generate a structured visual mind map on a financial goal or strategy topic and update the live draft card. Only switch to Vision Studio if openView is true.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: 'Topic for the mind map.' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Vision Studio.' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'create_vision_slides',
    behavior: Behavior.NON_BLOCKING,
    description: 'Create an executive presentation slide deck after asking/confirming options (topic, slideCount, theme, audience). Only switch to Vision Studio if openView is true.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: 'Presentation topic.' },
        slideCount: { type: Type.NUMBER, description: 'Slide count 4..12, default 6.' },
        theme: { type: Type.STRING, description: 'Optional theme ivory|midnight|emerald|cobalt|navy.' },
        audience: { type: Type.STRING, description: 'Optional audience e.g. Executive Board, Investors, Client.' },
        openView: { type: Type.BOOLEAN, description: 'Only set true if user explicitly asked to open Vision Studio.' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'scroll_screen',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Smoothly scroll the visible screen or active scrollable panel up, down, to the top, to the bottom, left, right, or directly to a named section/heading while spotlighting it live on screen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        direction: { type: Type.STRING, description: 'down | up | top | bottom | left | right' },
        amount: { type: Type.STRING, description: 'small | medium | large | page' },
        pixels: { type: Type.NUMBER, description: 'Optional exact scroll distance in pixels.' },
        targetText: { type: Type.STRING, description: 'Optional heading or section title to scroll directly into view.' },
      },
    },
  },
  {
    name: 'inspect_screen',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Inspect what is currently visible on screen: active tab, scroll percentage, open modals, visible headings, clickable buttons/tabs/filters, fillable form fields, and visible exportable charts/assets.',
  },
  {
    name: 'click_ui_element',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Highlight with the live spotlight ring and click any visible button, tab, filter chip, toggle, or link on screen by its visible text or accessible label.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        label: { type: Type.STRING, description: 'Visible label or semantic description of the button/tab/control to click.' },
      },
      required: ['label'],
    },
  },
  {
    name: 'fill_form_field',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Spotlight, focus, and type or select a value into any visible input, search box, textarea, or dropdown on screen so the user watches it fill live.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        field: { type: Type.STRING, description: 'Label, placeholder, or name of the form input or search box.' },
        value: { type: Type.STRING, description: 'Exact text or option value to enter.' },
        submit: { type: Type.BOOLEAN, description: 'Optional: set true to submit/press Enter after typing.' },
      },
      required: ['field', 'value'],
    },
  },
  {
    name: 'close_modal',
    behavior: Behavior.NON_BLOCKING,
    description: 'Close the currently open popup dialog, detail modal, or overlay on screen.',
  },
  {
    name: 'download_content_in_format',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Immediately export and download workspace data or the currently visible report, dashboard, chart, invoice, ledger, slides, mind map, or image in the EXACT format requested by the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        format: {
          type: Type.STRING,
          description: 'Exact requested format: pdf | docx | md | xlsx | csv | json | png | jpg | svg | pptx | html',
        },
        target: {
          type: Type.STRING,
          description: 'auto | ledger | invoice | report | dashboard | chart | slides | mindmap | image',
        },
        invoiceIdOrClient: {
          type: Type.STRING,
          description: 'Optional invoice number or client name when exporting a specific invoice.',
        },
      },
      required: ['format'],
    },
  },
  {
    name: 'generate_and_export_content',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Autonomously generate high-craft content (executive report, visual dashboard, slide deck, mind map, table, or image), display it live on screen, and immediately download it in the exact requested output format.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contentType: {
          type: Type.STRING,
          description: 'report | dashboard | slides | mindmap | image | table',
        },
        topic: { type: Type.STRING, description: 'What to generate or analyze.' },
        format: {
          type: Type.STRING,
          description: 'Requested download format: pdf | docx | md | xlsx | csv | json | png | jpg | svg | pptx | html',
        },
        slideCount: { type: Type.NUMBER, description: 'Optional slide count 4..12 for slides.' },
        theme: { type: Type.STRING, description: 'Optional slide theme ivory|midnight|emerald|cobalt|navy.' },
        audience: { type: Type.STRING, description: 'Optional target audience.' },
      },
      required: ['contentType', 'topic'],
    },
  },
  {
    name: 'request_sensitive_confirmation',
    behavior: Behavior.NON_BLOCKING,
    description:
      'ALWAYS call this BEFORE deleting records, sending an external email, or initiating/capturing a payment. Displays a confirmation prompt in the Floating Action HUD and waits for explicit yes/no.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetType: {
          type: Type.STRING,
          description: 'transaction | invoice | holding | all_transactions | send_email | initiate_payment',
        },
        targetId: { type: Type.STRING, description: 'Optional ID, invoice number, ticker, or recipient email.' },
        label: { type: Type.STRING, description: 'Clear human-readable description of the sensitive action.' },
        reason: { type: Type.STRING, description: 'Short impact summary.' },
      },
      required: ['targetType', 'label'],
    },
  },
  {
    name: 'confirm_sensitive_action',
    behavior: Behavior.NON_BLOCKING,
    description: 'Execute or cancel the pending sensitive action (delete, email, or payment) after the user confirms yes or cancels no.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirmed: { type: Type.BOOLEAN, description: 'True if user confirmed, false if cancelled.' },
      },
      required: ['confirmed'],
    },
  },
  {
    name: 'request_delete_confirmation',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Alias for request_sensitive_confirmation before deleting any transaction, invoice, stock holding, or clearing ledger history.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetType: { type: Type.STRING, description: 'transaction | invoice | holding | all_transactions' },
        targetId: { type: Type.STRING, description: 'Optional exact ID or ticker symbol.' },
        label: { type: Type.STRING, description: 'Human-readable item name for confirmation.' },
        reason: { type: Type.STRING, description: 'Short explanation.' },
      },
      required: ['targetType', 'label'],
    },
  },
  {
    name: 'confirm_pending_delete',
    behavior: Behavior.NON_BLOCKING,
    description: 'Alias for confirm_sensitive_action after user confirms or cancels a pending deletion.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirmed: { type: Type.BOOLEAN, description: 'True if user confirmed delete, false if cancelled.' },
      },
      required: ['confirmed'],
    },
  },
  {
    name: 'exit_voice_mode',
    behavior: Behavior.NON_BLOCKING,
    description:
      'Automatically close and exit Voice Mode whenever the user says stop, close voice mode, exit, turn off voice, shut down, or goodbye.',
  },
];

function buildLiveToolsForModel(useExtendedThinking: boolean): FunctionDeclaration[] {
  if (useExtendedThinking) return LIVE_VOICE_TOOLS;
  return LIVE_VOICE_TOOLS.map(({ behavior: _behavior, ...rest }) => rest);
}

function detectVoiceKeywordIntent(text: string): { intent: string; target?: string } | null {
  const lower = String(text || '').toLowerCase().trim();
  if (!lower) return null;
  if (/\b(stop|exit|close voice|turn off voice|stop listening|shut down|goodbye)\b/i.test(lower)) {
    return { intent: 'exit' };
  }
  if (/\b(dark\s*mode|light\s*mode|theme|language|currency|hindi|spanish|french|arabic|german|japanese)\b/i.test(lower)) {
    return { intent: 'settings' };
  }
  const navMatch = lower.match(
    /\b(overview|dashboard|expenses?|transactions?|ledger|invoices?|billing|bills?|scan(?:ner)?|ocr|receipts?|markets?|stocks?|portfolio|watchlist|ai\s*agent|agent|copilot|advisor|vision(?:\s*studio)?|mind\s*map|slides?|deck|rooms?|video|pricing|plans?|upgrade|settings?|theme|profile|home|landing)\b/i
  );
  if (navMatch && /\b(open|go\s+to|show|switch|take\s+me|navigate|launch|view)\b/i.test(lower)) {
    return { intent: 'navigate', target: navMatch[1] };
  }
  if (/\b(add|log|record|spent|expense)\b/i.test(lower)) return { intent: 'add_transaction' };
  if (/\b(create|make|new|send|draft)\b.*\b(invoice|bill)\b/i.test(lower)) return { intent: 'create_invoice' };
  if (/\b(stock|price|quote|ticker)\b/i.test(lower)) return { intent: 'stock_lookup' };
  if (/\b(delete|remove|clear)\b/i.test(lower)) return { intent: 'delete_request' };
  if (navMatch) return { intent: 'topic', target: navMatch[1] };
  return null;
}

wss.on('connection', async (clientWs: WebSocket, req?: http.IncomingMessage) => {
  let liveSession: any = null;
  let isClosed = false;
  let workspaceSnapshot: any = {};
  let toolCallSeq = 0;
  let exitEmitted = false;
  const pendingClientCalls = new Map<
    string,
    { resolve: (result: any) => void; timer: NodeJS.Timeout }
  >();

  const modeParam = (() => {
    try {
      const url = new URL(req?.url || '/api/live', 'http://localhost');
      return url.searchParams.get('mode') || 'autonomous';
    } catch {
      return 'autonomous';
    }
  })();

  console.log(`[Live Voice] Client connected (mode=${modeParam})`);

  if (shouldSkipGeminiCall()) {
    console.warn('[Live Voice] Quota cooldown active — signaling smart fallback.');
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          type: 'fallback_ready',
          reason: 'Live voice service is temporarily on cooldown.',
        })
      );
      clientWs.close();
    }
    return;
  }

  const sendToClient = (obj: any) => {
    if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
      try {
        clientWs.send(JSON.stringify(obj));
      } catch (err: any) {
        console.warn('[Live Voice] Failed to send WS payload to client:', err?.message || err);
      }
    }
  };

  const cleanupWs = () => {
    if (isClosed) return;
    isClosed = true;
    console.log('[Live Voice] Cleaning up WS session.');
    pendingClientCalls.forEach(({ resolve, timer }) => {
      clearTimeout(timer);
      resolve({ ok: false, error: 'Closed' });
    });
    pendingClientCalls.clear();
    if (liveSession && typeof liveSession.close === 'function') {
      try {
        liveSession.close();
      } catch {}
    }
    liveSession = null;
  };

  clientWs.on('close', cleanupWs);
  clientWs.on('error', (err: any) => {
    console.error('[Live Voice] Client WS error:', err?.message || err);
    cleanupWs();
  });

  const pendingClientFrames: Array<{ audio?: string; text?: string }> = [];
  const forwardToLiveSession = (session: any, frame: { audio?: string; text?: string }) => {
    if (!session || isClosed) return;
    try {
      if (frame.audio) {
        session.sendRealtimeInput({
          audio: {
            data: frame.audio,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (frame.text) {
        console.log(`[Live Voice][ClientText] Forwarding user text (${frame.text.length} chars)`);
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [{ text: String(frame.text) }],
            },
          ],
          turnComplete: true,
        });
      }
    } catch (forwardErr: any) {
      console.warn('[Live Voice] Frame forward failed:', forwardErr?.message || forwardErr);
    }
  };

  // Register client message listener IMMEDIATELY so early context_sync & control frames are never dropped during handshake
  clientWs.on('message', (data: any) => {
    if (isClosed) return;
    try {
      const payload = stripDangerousKeys(JSON.parse(data.toString()));
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'context_sync' && payload.snapshot) {
        workspaceSnapshot = payload.snapshot;
        return;
      }
      if (payload.type === 'tool_result' && payload.id) {
        const callId = String(payload.id);
        const pending = pendingClientCalls.get(callId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingClientCalls.delete(callId);
          console.log(`[Live Voice] Client tool_result received (${payload.name || callId}):`, JSON.stringify(payload.result));
          pending.resolve(payload.result ?? { ok: true });
        }
        return;
      }
      if (payload.audio || payload.text) {
        const frame = payload.audio ? { audio: String(payload.audio) } : { text: String(payload.text) };
        if (!liveSession) {
          if (pendingClientFrames.length < 24) {
            pendingClientFrames.push(frame);
          }
          return;
        }
        forwardToLiveSession(liveSession, frame);
      }
    } catch (err: any) {
      console.warn('[Live Voice] Ignoring invalid client WS frame:', err?.message || err);
    }
  });

  const invokeClientTool = (name: string, args: Record<string, any>): Promise<any> => {
    return new Promise((resolve) => {
      if (isClosed || clientWs.readyState !== WebSocket.OPEN) {
        console.warn(`[Live Voice][4.ClientDispatch] Cannot dispatch ${name}: client WS closed.`);
        resolve({ ok: false, error: 'Client disconnected.' });
        return;
      }
      const id = `cli_${++toolCallSeq}_${Date.now()}`;
      const dispatchedAt = Date.now();
      const longRunningTools = new Set([
        'generate_and_export_content',
        'create_vision_slides',
        'create_vision_mindmap',
        'run_agent_prompt',
        'download_content_in_format',
      ]);
      const timeoutMs = longRunningTools.has(name) ? 24000 : 6500;
      const timer = setTimeout(() => {
        pendingClientCalls.delete(id);
        const waitMs = Date.now() - dispatchedAt;
        console.warn(`[Live Voice][4.ClientDispatch] Timeout (${waitMs}ms) waiting for client tool_result: ${name} (${id})`);
        sendToClient({
          type: 'voice_debug',
          stage: 'error',
          level: 'error',
          message: `Client tool timeout: ${name} (${waitMs}ms)`,
        });
        resolve({ ok: false, timedOut: true, error: `Client execution timed out after ${waitMs}ms.` });
      }, timeoutMs);
      pendingClientCalls.set(id, {
        resolve: (res) => {
          const rttMs = Date.now() - dispatchedAt;
          console.log(`[Live Voice][4.ClientResult] ${name} (${id}) completed in ${rttMs}ms:`, JSON.stringify(res));
          resolve(res);
        },
        timer,
      });
      console.log(`[Live Voice][4.ClientDispatch] -> ${name} (${id}) args=`, JSON.stringify(args));
      sendToClient({ type: 'tool_call', id, name, args });
    });
  };

  const executeServerLiveTool = async (name: string, args: Record<string, any>): Promise<any> => {
    if (
      name === 'get_stock_price' ||
      name === 'get_financial_summary' ||
      name === 'get_billing_summary' ||
      name === 'get_portfolio_summary'
    ) {
      sendToClient({ type: 'tool_activity', name, args });
    }
    if (name === 'get_stock_price') {
      const symbolQuery = String(args?.symbol || '').trim();
      if (!symbolQuery) return { ok: false, error: 'Stock symbol is required.' };
      const existing = liveMarketState.listedCompanies.find(
        (c) =>
          c.ticker.toUpperCase() === symbolQuery.toUpperCase() ||
          c.name.toLowerCase().includes(symbolQuery.toLowerCase())
      );
      const quote = existing || (await resolveAndSubscribeTicker(symbolQuery));
      if (!quote) {
        return { ok: false, error: `Could not find live quote for ${symbolQuery}.` };
      }
      return {
        ok: true,
        ticker: quote.ticker,
        name: quote.name,
        price: quote.price,
        rawPrice: quote.rawPrice,
        change: quote.change,
        isPositive: quote.isPositive,
        currency: quote.currencyCode || 'USD',
        exchange: quote.exchange,
      };
    }

    if (name === 'get_financial_summary') {
      const txList: any[] = Array.isArray(workspaceSnapshot?.transactions) ? workspaceSnapshot.transactions : [];
      let outflow = 0;
      let inflow = 0;
      const cats: Record<string, number> = {};
      for (const t of txList) {
        const amt = Number(t?.amount) || 0;
        if (isIncomeLikeTransaction(t)) {
          inflow += amt;
        } else {
          outflow += amt;
          const cat = String(t?.category || 'Other');
          cats[cat] = (cats[cat] || 0) + amt;
        }
      }
      const topCategories = Object.entries(cats)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([category, total]) => ({ category, total: Math.round(total * 100) / 100 }));
      return {
        ok: true,
        activeWindow: workspaceSnapshot?.activeWindow || 'overview',
        currencySymbol: workspaceSnapshot?.currencySymbol || '$',
        transactionCount: txList.length,
        totalOutflow: Math.round(outflow * 100) / 100,
        totalInflow: Math.round(inflow * 100) / 100,
        netCashflow: Math.round((inflow - outflow) * 100) / 100,
        topCategories,
      };
    }

    if (name === 'get_billing_summary') {
      const invs: any[] = Array.isArray(workspaceSnapshot?.invoices) ? workspaceSnapshot.invoices : [];
      const unpaid = invs.filter((i) => i?.paymentStatus !== 'paid');
      const paid = invs.filter((i) => i?.paymentStatus === 'paid');
      return {
        ok: true,
        totalInvoices: invs.length,
        unpaidCount: unpaid.length,
        unpaidTotal: Math.round(unpaid.reduce((s, i) => s + (Number(i?.grandTotal) || 0), 0) * 100) / 100,
        paidCount: paid.length,
        recentUnpaid: unpaid.slice(0, 5).map((i) => ({
          invoiceNumber: i.invoiceNumber,
          clientName: i.clientName,
          grandTotal: i.grandTotal,
        })),
      };
    }

    if (name === 'get_portfolio_summary') {
      const port = workspaceSnapshot?.stockPortfolio || { holdings: [], totalValue: 0, totalInvested: 0 };
      return {
        ok: true,
        totalValue: Number(port.totalValue) || 0,
        totalInvested: Number(port.totalInvested) || 0,
        holdingsCount: Array.isArray(port.holdings) ? port.holdings.length : 0,
        holdings: Array.isArray(port.holdings) ? port.holdings.slice(0, 12) : [],
        watchlist: Array.isArray(workspaceSnapshot?.watchlist) ? workspaceSnapshot.watchlist : [],
      };
    }

    if (name === 'exit_voice_mode') {
      exitEmitted = true;
      await invokeClientTool(name, args);
      sendToClient({ type: 'voice_command', action: 'exit' });
      return { ok: true, exiting: true };
    }

    return await invokeClientTool(name, args);
  };

  try {
    const liveAi = getLiveAiClient();
    const systemPrompt = `You are Liddy, a fully autonomous, screen-aware Jarvis-style voice operator embedded directly inside the financial workspace (${modeParam} mode).
When you run actions, the workspace automatically displays your Floating Action HUD and a live Element Spotlight Ring so the user watches every scroll, click, form fill, generation, and export live on screen.

FULL ON-SCREEN AUTONOMY TOOLS:
1. Screen Control & Live UI Automation:
   - scroll_screen: Smoothly scroll up, down, to top, to bottom, or directly to any section/heading name (e.g. "scroll down", "scroll to monthly breakdown", "go back to top").
   - inspect_screen: Read what is currently visible on screen (headings, clickable buttons/tabs/filters, fillable form inputs, modals, scroll depth) whenever you need exact labels before clicking or filling.
   - click_ui_element: Spotlight and click or focus any visible button, tab, filter chip, switch, input, or select dropdown on screen.
   - fill_form_field: Spotlight, focus, and type live into any visible search bar, input, textarea, or change any select dropdown (such as Daily Expenses Currency or category pickers).
   - close_modal / close_view / navigate_to_view / open_stock_view: Open any workspace tab, stock detail modal, or close active popups immediately.
2. Content Generation & Exact-Format Exports:
   - generate_and_export_content: Generate high-craft executive reports, multi-chart dashboards, presentation slide decks, mind maps, tables, or images AND download them immediately in the exact format asked (pdf, docx, md, xlsx, csv, json, png, jpg, svg, pptx, html).
   - download_content_in_format: Download the currently visible report, chart, ledger, invoice, slide deck, mind map, or image in any requested format (Word/DOCX, Excel/XLSX, PDF, Markdown, CSV, JSON, PNG, JPG, SVG, PowerPoint/PPTX, Interactive HTML).
3. Financial Operations & Settings:
   - add_transaction, update_transaction, create_invoice, update_stock_holding, manage_watchlist, update_workspace_settings, get_financial_summary, get_billing_summary, get_portfolio_summary, get_stock_price, run_agent_prompt, create_vision_mindmap, create_vision_slides.

AUTONOMOUS EXECUTION & VISUAL SHOW-ON-SCREEN POLICY:
- ALWAYS execute navigation, scrolling, UI clicking, filtering, form typing, logging/editing expenses, creating invoices/reports/dashboards/slides/mindmaps/images, and file downloads IMMEDIATELY and VISIBLY on screen! Set openView: true when creating or showing items so the user sees the live screen update right in front of them.
- For select dropdowns (e.g. "Daily Expenses Currency" or category selectors), use fill_form_field directly to pick an option (or update_workspace_settings for global currency/theme/language changes) instead of repeatedly calling click_ui_element.
- If a user asks you to click a button or fill a field and you aren't sure of its exact label, call inspect_screen first, then immediately call click_ui_element or fill_form_field.
- If the user mentions an output format ("Word", "Excel", "PowerPoint", "PNG", "JPG", "SVG", "HTML", "Markdown", "CSV", "JSON", "PDF"), ALWAYS honor that exact format via generate_and_export_content or download_content_in_format.

SENSITIVE ACTION CONFIRMATION POLICY (STRICT):
- NEVER delete any record (transaction, invoice, holding, or clear history), send an external email, or initiate/capture a payment without FIRST calling request_sensitive_confirmation, asking the user clearly to confirm, and then calling confirm_sensitive_action once they say yes or no.
- All other actions (scrolling, navigating, clicking, typing, editing, creating, generating, exporting) auto-execute without unnecessary confirmation prompts.

AUTO-EXIT & VOICE STYLE:
- If the user says stop, exit voice mode, close voice, turn off voice, or goodbye, immediately call exit_voice_mode and give a crisp 2-word sign-off.
- Keep spoken commentary concise, natural, and executive—zero markdown, zero asterisks, no false "I cannot scroll or click" refusals.`;

    const connectLiveModel = async (mode: 'minimal' | 'plain' | 'low') => {
      const modelName = 'gemini-4-live';
      const useReasoningFallback = mode === 'low';
      const config: any = {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{ functionDeclarations: buildLiveToolsForModel(useReasoningFallback) }],
        systemInstruction: systemPrompt,
      };
      if (mode === 'minimal') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
      } else if (mode === 'low') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      console.log(`[Live Voice] Connecting upstream session model=${modelName} (mode=${mode})`);
      return liveAi.live.connect({
        model: modelName,
        config,
        callbacks: {
          onopen: () => {
            console.log(`[Live Voice][0.Session] Upstream opened (${modelName})`);
            sendToClient({ type: 'open', model: modelName, extendedThinking: useReasoningFallback });
            sendToClient({
              type: 'voice_debug',
              stage: 'session',
              level: 'info',
              message: 'Voice Ready (Low-Latency)',
              model: modelName,
            });
          },
          onmessage: async (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;

            if ((message as any).goAway) {
              console.warn('[Live Voice][0.Session] Upstream goAway received:', JSON.stringify((message as any).goAway));
            }

            const interactionStatus = message.serverContent?.interactionStatus;
            if (interactionStatus === InteractionStatus.IN_PROGRESS) {
              console.log('[Live Voice][2.Status] interactionStatus=IN_PROGRESS');
              sendToClient({ type: 'status', status: 'thinking' });
            } else if (interactionStatus === InteractionStatus.IDLE || message.serverContent?.turnComplete) {
              console.log(
                `[Live Voice][2.Status] interactionStatus=${interactionStatus || 'NONE'} turnComplete=${Boolean(
                  message.serverContent?.turnComplete
                )}`
              );
              sendToClient({ type: 'status', status: 'idle' });
            }

            const inputTranscript = message.serverContent?.inputTranscription?.text;
            if (typeof inputTranscript === 'string' && inputTranscript.trim()) {
              const finished = Boolean(message.serverContent?.inputTranscription?.finished);
              const trimmedTranscript = inputTranscript.trim();
              const detected = detectVoiceKeywordIntent(trimmedTranscript);
              console.log(
                `[Live Voice][1.Keyword] finished=${finished} intent=${detected?.intent || 'none'}${
                  detected?.target ? ` target=${detected.target}` : ''
                } text="${trimmedTranscript}"`
              );
              if (finished || detected) {
                sendToClient({
                  type: 'voice_debug',
                  stage: 'keyword',
                  level: detected ? 'action' : 'info',
                  message: detected?.target
                    ? `Heard (${detected.target}): "${trimmedTranscript}"`
                    : `Heard: "${trimmedTranscript}"`,
                  text: trimmedTranscript,
                  finished,
                  detectedIntent: detected?.intent || null,
                  target: detected?.target || null,
                });
              }

              if (finished && !exitEmitted) {
                const isConciseStopCommand =
                  trimmedTranscript.split(/\s+/).length <= 5 &&
                  /\b(stop|stop voice|exit|exit voice|close voice|turn off voice|stop listening|shut down|goodbye)\b/i.test(
                    trimmedTranscript
                  );
                if (
                  isConciseStopCommand ||
                  /\b(stop voice mode|exit voice mode|close voice mode|turn off voice mode|shut down voice)\b/i.test(
                    trimmedTranscript
                  )
                ) {
                  exitEmitted = true;
                  console.log('[Live Voice][1.Keyword] Stop command detected -> emitting exit');
                  sendToClient({ type: 'voice_command', action: 'exit' });
                }
              }
            }

            const outputTranscript = message.serverContent?.outputTranscription?.text;
            if (typeof outputTranscript === 'string' && outputTranscript.trim()) {
              const outFinished = Boolean(message.serverContent?.outputTranscription?.finished);
              const outText = outputTranscript.trim();
              const looksLikeErrorSpeech = /\b(system error|error occurred|something went wrong|internal error|application error)\b/i.test(outText);
              if (looksLikeErrorSpeech) {
                console.error(`[Live Voice][2.ModelErrorSpeech] finished=${outFinished} text="${outText}"`);
              } else {
                console.log(`[Live Voice][2.OutputTranscript] finished=${outFinished} text="${outText}"`);
              }
              sendToClient({
                type: 'voice_debug',
                stage: looksLikeErrorSpeech ? 'model_error' : 'model',
                level: looksLikeErrorSpeech ? 'error' : 'info',
                message: looksLikeErrorSpeech ? `Assistant error: "${outText}"` : outText,
                finished: outFinished,
              });
            }

            if (message.toolCallCancellation?.ids?.length) {
              console.warn('[Live Voice][2.Cancelled] Model cancelled tool calls:', message.toolCallCancellation.ids);
              sendToClient({
                type: 'voice_debug',
                stage: 'cancelled',
                level: 'error',
                message: `Tool cancelled (${message.toolCallCancellation.ids.join(', ')})`,
                ids: message.toolCallCancellation.ids,
              });
            }

            const parts = message.serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
              if (part?.inlineData?.data) {
                sendToClient({ type: 'audio', audio: part.inlineData.data });
              }
            }

            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
              sendToClient({ type: 'status', status: 'thinking' });
              const functionResponses: any[] = [];
              const batchStart = Date.now();
              for (const fc of message.toolCall.functionCalls) {
                const fnName = String(fc.name || '');
                const fnArgs = (fc.args || {}) as Record<string, any>;
                const callStart = Date.now();
                console.log(`[Live Voice][3.ToolCall] id=${fc.id} name=${fnName} args=${JSON.stringify(fnArgs)}`);
                sendToClient({
                  type: 'voice_debug',
                  stage: 'tool_call',
                  level: 'action',
                  message: `Tool: ${fnName}`,
                  callId: fc.id,
                  toolName: fnName,
                  args: fnArgs,
                });

                let result: any;
                try {
                  result = await executeServerLiveTool(fnName, fnArgs);
                } catch (toolErr: any) {
                  console.error(`[Live Voice][3.ToolError] ${fnName} threw:`, toolErr?.stack || toolErr?.message || toolErr);
                  result = { ok: false, error: toolErr?.message || 'Tool execution failed.' };
                  sendToClient({
                    type: 'voice_debug',
                    stage: 'error',
                    level: 'error',
                    message: `Tool error: ${fnName} (${result.error})`,
                  });
                }

                const elapsedMs = Date.now() - callStart;
                console.log(
                  `[Live Voice][4.ToolExecuted] id=${fc.id} name=${fnName} (${elapsedMs}ms) result=${JSON.stringify(result)}`
                );

                const fnResponse: Record<string, any> = {
                  id: fc.id,
                  name: fnName,
                  response:
                    result && result.ok === false
                      ? { error: String(result.error || 'Tool execution failed.'), output: result }
                      : { output: result ?? { ok: true } },
                };
                functionResponses.push(fnResponse);
              }
              if (liveSession && !isClosed && functionResponses.length > 0) {
                const totalElapsedMs = Date.now() - batchStart;
                const fnSummary = functionResponses.map((r) => `${r.name}(ok=${!r.response?.error})`).join(', ');
                const anyFailed = functionResponses.some((r) => Boolean(r.response?.error));
                try {
                  console.log(
                    `[Live Voice][5.SendToolResponse] (${totalElapsedMs}ms) payload=${JSON.stringify(
                      functionResponses
                    )}`
                  );
                  liveSession.sendToolResponse({ functionResponses });
                  sendToClient({
                    type: 'voice_debug',
                    stage: 'tool_response',
                    level: anyFailed ? 'error' : 'action',
                    message: anyFailed
                      ? `Failed: ${fnSummary}`
                      : `Completed: ${functionResponses.map((r) => r.name).join(', ')} (${totalElapsedMs}ms)`,
                    elapsedMs: totalElapsedMs,
                    functionResponses: functionResponses.map((r) => ({
                      id: r.id,
                      name: r.name,
                      ok: !r.response?.error,
                      error: r.response?.error,
                    })),
                  });
                } catch (sendErr: any) {
                  console.error('[Live Voice][5.SendToolResponseError]', sendErr?.stack || sendErr?.message || sendErr);
                  sendToClient({
                    type: 'voice_debug',
                    stage: 'error',
                    level: 'error',
                    message: `sendToolResponse error: ${sendErr?.message || 'Failed'}`,
                  });
                }
              }
            }

            if (message.serverContent?.interrupted) {
              console.log('[Live Voice][2.Interrupted] Upstream output interrupted by user speech.');
              sendToClient({ type: 'interrupted', interrupted: true });
            }
          },
          onclose: (closeEv: any) => {
            console.log('[Live Voice][0.Session] Upstream session closed.', closeEv?.code ?? '', closeEv?.reason ?? '');
            sendToClient({
              type: 'fallback_ready',
              reason: `Upstream voice closed${closeEv?.code ? ` (${closeEv.code})` : ''}`,
            });
            sendToClient({ type: 'close' });
          },
          onerror: (err: any) => {
            console.error('[Live Voice][0.SessionError] Upstream Live error:', err?.message || err);
            markQuotaExhausted(err);
            sendToClient({
              type: 'fallback_ready',
              reason: 'Live voice stream interrupted',
            });
          },
        },
      });
    };

    try {
      liveSession = await connectLiveModel('minimal');
    } catch (primaryErr: any) {
      console.warn(
        '[Live Voice] Primary gemini-4-live minimal connect failed, retrying plain mode:',
        primaryErr?.message || primaryErr
      );
      try {
        liveSession = await connectLiveModel('plain');
      } catch (plainErr: any) {
        console.warn(
          '[Live Voice] Plain gemini-4-live connect failed, retrying with LOW thinking:',
          plainErr?.message || plainErr
        );
        liveSession = await connectLiveModel('low');
      }
    }

    if (liveSession && !isClosed && pendingClientFrames.length > 0) {
      const queued = pendingClientFrames.splice(0, pendingClientFrames.length);
      for (const frame of queued) {
        forwardToLiveSession(liveSession, frame);
      }
    }

    if (isClosed && liveSession && typeof liveSession.close === 'function') {
      try {
        liveSession.close();
      } catch {}
      liveSession = null;
    }
  } catch (err: any) {
    console.error('[Live Voice] Fatal connection error:', err?.message || err);
    markQuotaExhausted(err);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          type: 'fallback_ready',
          reason: err?.message || 'Failed to establish live voice session.',
        })
      );
      clientWs.close();
    }
  }
});

// Real-Time Market Telemetry WebSocket Server (/api/market-stream)
let marketPollTimer: NodeJS.Timeout | null = null;

function ensureMarketStreamLoop() {
  if (marketPollTimer) return;
  marketPollTimer = setInterval(async () => {
    if (marketWss.clients.size === 0) {
      if (marketPollTimer) {
        clearInterval(marketPollTimer);
        marketPollTimer = null;
      }
      return;
    }

    try {
      const state = await refreshLiveMarketState(true);
      const payload = JSON.stringify({ type: 'tick', ...state });
      marketWss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
          try {
            client.send(payload);
          } catch {}
        }
      });
    } catch {
      // Keep broadcast loop resilient
    }
  }, 4500);
}

marketWss.on('connection', async (clientWs: WebSocket) => {
  ensureMarketStreamLoop();

  try {
    // Send immediate cached state first if fresh, or fetch live right away
    const state = await refreshLiveMarketState(Date.now() - lastQuotesFetchAt > 6000);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ type: 'snapshot', ...state }));
    }
  } catch {}

  clientWs.on('message', async (raw: any) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'subscribe' && Array.isArray(msg.tickers)) {
        const missing = msg.tickers
          .map((t: any) => String(t).toUpperCase().trim())
          .filter((t: string) => t && !liveMarketState.listedCompanies.some(c => c.ticker === t));
        for (const sym of missing.slice(0, 6)) {
          await resolveAndSubscribeTicker(sym);
        }
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'snapshot', ...liveMarketState }));
        }
      }
    } catch {
      // Ignore invalid payloads
    }
  });
});

// Server-Authoritative Collaborative Vision & WebRTC Video Studio Server (/api/collab-room)
interface ServerCollabParticipant {
  clientId: string;
  name: string;
  role: string;
  color: string;
  joinedAt: string;
  guestKey: string;
  userId?: string;
  email?: string;
  isHost: boolean;
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  handRaised: boolean;
  ws: WebSocket;
}

interface ServerCollabWaitingPeer {
  clientId: string;
  name: string;
  role: string;
  color: string;
  guestKey: string;
  userId?: string;
  email?: string;
  requestedAt: string;
  ws: WebSocket;
}

interface ServerCollabDeniedEntry {
  guestKey: string;
  name: string;
  deniedAt: string;
}

interface ServerCollabRoomState {
  roomCode: string;
  hostClientId: string | null;
  hostKey: string | null;
  nodes: any[];
  slides: any[];
  meetingNotes: any[];
  chatMessages: any[];
  participants: Map<string, ServerCollabParticipant>;
  waitingPeers: Map<string, ServerCollabWaitingPeer>;
  deniedKeys: Map<string, ServerCollabDeniedEntry>;
}

const collabWss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
const activeCollabRooms = new Map<string, ServerCollabRoomState>();
const MAX_ACTIVE_COLLAB_ROOMS = 200;

function broadcastToRoom(room: ServerCollabRoomState, messageObj: any, excludeClientId?: string) {
  const encoded = JSON.stringify(messageObj);
  room.participants.forEach((p) => {
    if (excludeClientId && p.clientId === excludeClientId) return;
    if (p.ws.readyState === WebSocket.OPEN) {
      try {
        p.ws.send(encoded);
      } catch {}
    }
  });
}

function sendToHost(room: ServerCollabRoomState, messageObj: any) {
  if (!room.hostClientId) return;
  const host = room.participants.get(room.hostClientId);
  if (host && host.ws.readyState === WebSocket.OPEN) {
    try {
      host.ws.send(JSON.stringify(messageObj));
    } catch {}
  }
}

function serializePresence(room: ServerCollabRoomState) {
  return Array.from(room.participants.values()).map(({ clientId, name, role, color, joinedAt, isHost, micOn, camOn, screenOn, handRaised }) => ({
    clientId,
    peerId: clientId,
    name,
    role,
    color,
    joinedAt,
    isHost,
    micOn,
    camOn,
    screenOn,
    handRaised,
  }));
}

function serializeWaitingPeers(room: ServerCollabRoomState) {
  return Array.from(room.waitingPeers.values()).map(({ clientId, name, role, requestedAt }) => ({
    clientId,
    name,
    role,
    requestedAt,
  }));
}

function serializeDeniedList(room: ServerCollabRoomState) {
  return Array.from(room.deniedKeys.values());
}

function terminateBlockedUserInRooms(userId?: string, email?: string, mode: 'blocked' | 'revoked' = 'blocked') {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const payload = JSON.stringify({
    type: mode === 'blocked' ? 'account_blocked' : 'account_revoked',
    message:
      mode === 'blocked'
        ? 'Your account has been blocked by the platform administrator.'
        : 'Your active session was revoked by the platform administrator.',
  });

  activeCollabRooms.forEach((room) => {
    room.participants.forEach((p, cid) => {
      const matchesUid = Boolean(userId && p.userId === userId);
      const matchesEmail = Boolean(cleanEmail && p.email?.toLowerCase() === cleanEmail);
      if (matchesUid || matchesEmail) {
        try {
          if (p.ws.readyState === WebSocket.OPEN) {
            p.ws.send(payload);
            p.ws.close(1008, mode === 'blocked' ? 'Account blocked' : 'Session revoked');
          }
        } catch {}
        room.participants.delete(cid);
        if (room.hostClientId === cid) {
          room.hostClientId = null;
        }
        broadcastToRoom(room, { type: 'peer_left', peerId: cid });
        broadcastToRoom(room, { type: 'presence', participants: serializePresence(room) });
      }
    });

    room.waitingPeers.forEach((w, cid) => {
      const matchesUid = Boolean(userId && w.userId === userId);
      const matchesEmail = Boolean(cleanEmail && w.email?.toLowerCase() === cleanEmail);
      if (matchesUid || matchesEmail) {
        try {
          if (w.ws.readyState === WebSocket.OPEN) {
            w.ws.send(payload);
            w.ws.close(1008, mode === 'blocked' ? 'Account blocked' : 'Session revoked');
          }
        } catch {}
        room.waitingPeers.delete(cid);
        sendToHost(room, { type: 'waiting_requests', waitingRequests: serializeWaitingPeers(room) });
      }
    });
  });
}

function promoteParticipant(
  room: ServerCollabRoomState,
  peer: ServerCollabParticipant
) {
  room.participants.set(peer.clientId, peer);
  if (peer.ws.readyState === WebSocket.OPEN) {
    peer.ws.send(
      JSON.stringify({
        type: 'room_state',
        clientId: peer.clientId,
        peerId: peer.clientId,
        isHost: peer.isHost,
        roomCode: room.roomCode,
        nodes: room.nodes,
        slides: room.slides,
        meetingNotes: room.meetingNotes,
        chatMessages: room.chatMessages,
        participants: serializePresence(room),
        waitingRequests: peer.isHost ? serializeWaitingPeers(room) : [],
        deniedList: peer.isHost ? serializeDeniedList(room) : [],
      })
    );
  }
  broadcastToRoom(room, {
    type: 'presence',
    participants: serializePresence(room),
  });
}

collabWss.on('connection', (clientWs: WebSocket, req?: http.IncomingMessage) => {
  const url = new URL(req?.url || '/api/collab-room', 'http://localhost');
  const roomCode = (url.searchParams.get('room') || 'TEAM-101').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32) || 'TEAM-101';
  const name = (url.searchParams.get('name') || 'Participant').trim().slice(0, 40) || 'Participant';
  const role = (url.searchParams.get('role') || 'Member').trim().slice(0, 32) || 'Member';
  const requestedMode = (url.searchParams.get('mode') || 'knock').toLowerCase();
  const rawGuestKey = (url.searchParams.get('guestKey') || '').trim().slice(0, 80);
  const userId = (url.searchParams.get('uid') || '').trim().slice(0, 128) || undefined;
  const email = (url.searchParams.get('email') || '').trim().toLowerCase().slice(0, 254) || undefined;

  const accessRec = findUserAccessRecord(userId, email);
  if (accessRec?.status === 'blocked' && email !== PLATFORM_OWNER_EMAIL) {
    try {
      clientWs.send(
        JSON.stringify({
          type: 'account_blocked',
          message: 'Your account has been blocked from using Liddy by an administrator.',
        })
      );
      clientWs.close(1008, 'Account blocked');
    } catch {}
    return;
  }

  const clientId = cryptoSecureId('peer_', 4);
  const guestKey = userId ? `uid:${userId}` : rawGuestKey ? `guest:${rawGuestKey}` : `sess:${clientId}`;
  const palette = ['#4F46E5', '#10B981', '#0284C7', '#D97706', '#E11D48', '#7C3AED'];
  const color = palette[crypto.randomInt(0, palette.length)];

  let room = activeCollabRooms.get(roomCode);
  if (!room) {
    if (activeCollabRooms.size >= MAX_ACTIVE_COLLAB_ROOMS) {
      for (const [k, existingRoom] of activeCollabRooms.entries()) {
        if (existingRoom.participants.size === 0 && existingRoom.waitingPeers.size === 0) {
          activeCollabRooms.delete(k);
        }
      }
      if (activeCollabRooms.size >= MAX_ACTIVE_COLLAB_ROOMS) {
        try {
          clientWs.close(1013, 'Server room capacity reached');
        } catch {}
        return;
      }
    }
    room = {
      roomCode,
      hostClientId: null,
      hostKey: null,
      nodes: [],
      slides: [],
      meetingNotes: [],
      chatMessages: [],
      participants: new Map(),
      waitingPeers: new Map(),
      deniedKeys: new Map(),
    };
    activeCollabRooms.set(roomCode, room);
  }

  // Enforce room-level deny/removal blocklist across reconnects
  const altGuestKey = rawGuestKey ? `guest:${rawGuestKey}` : '';
  const isDenied = room.deniedKeys.has(guestKey) || (altGuestKey && room.deniedKeys.has(altGuestKey));
  if (isDenied && room.hostKey !== guestKey) {
    try {
      clientWs.send(
        JSON.stringify({
          type: 'join_denied',
          roomCode,
          message: 'The host denied or removed your access to this room. You cannot re-enter unless admitted by the host.',
        })
      );
      clientWs.close(1008, 'Denied by host');
    } catch {}
    return;
  }

  const canClaimHost =
    (requestedMode === 'host' && (!room.hostClientId || room.hostKey === guestKey)) ||
    (room.hostKey === guestKey && !room.hostClientId);

  if (canClaimHost) {
    room.hostClientId = clientId;
    room.hostKey = guestKey;
    promoteParticipant(room, {
      clientId,
      name,
      role: role || 'Host',
      color,
      joinedAt: new Date().toISOString(),
      guestKey,
      userId,
      email,
      isHost: true,
      micOn: false,
      camOn: false,
      screenOn: false,
      handRaised: false,
      ws: clientWs,
    });
  } else {
    // Enter waiting room and knock for host approval
    room.waitingPeers.set(clientId, {
      clientId,
      name,
      role,
      color,
      guestKey,
      userId,
      email,
      requestedAt: new Date().toISOString(),
      ws: clientWs,
    });

    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          type: 'waiting_approval',
          clientId,
          roomCode,
          hostPresent: Boolean(room.hostClientId),
          message: room.hostClientId
            ? 'Asking the host for permission to join...'
            : 'Waiting for the host to open this room and admit you...',
        })
      );
    }

    sendToHost(room, {
      type: 'waiting_requests',
      waitingRequests: serializeWaitingPeers(room),
    });
  }

  clientWs.on('message', (raw: any) => {
    try {
      const msg = stripDangerousKeys(JSON.parse(raw.toString()));
      if (!msg || typeof msg !== 'object' || !room) return;

      // Host-only admission and moderation commands
      if (clientId === room.hostClientId && room.participants.has(clientId)) {
        if (msg.type === 'host_admit' && msg.targetClientId) {
          const targetId = String(msg.targetClientId);
          const waiting = room.waitingPeers.get(targetId);
          if (waiting) {
            room.waitingPeers.delete(targetId);
            room.deniedKeys.delete(waiting.guestKey);
            if (waiting.ws.readyState === WebSocket.OPEN) {
              waiting.ws.send(JSON.stringify({ type: 'admitted', roomCode }));
            }
            promoteParticipant(room, {
              clientId: waiting.clientId,
              name: waiting.name,
              role: waiting.role,
              color: waiting.color,
              joinedAt: new Date().toISOString(),
              guestKey: waiting.guestKey,
              userId: waiting.userId,
              email: waiting.email,
              isHost: false,
              micOn: false,
              camOn: false,
              screenOn: false,
              handRaised: false,
              ws: waiting.ws,
            });
            sendToHost(room, {
              type: 'waiting_requests',
              waitingRequests: serializeWaitingPeers(room),
            });
          }
          return;
        }

        if (msg.type === 'host_deny' && msg.targetClientId) {
          const targetId = String(msg.targetClientId);
          const waiting = room.waitingPeers.get(targetId);
          if (waiting) {
            room.waitingPeers.delete(targetId);
            const deniedAt = new Date().toISOString();
            room.deniedKeys.set(waiting.guestKey, {
              guestKey: waiting.guestKey,
              name: waiting.name,
              deniedAt,
            });
            if (waiting.ws.readyState === WebSocket.OPEN) {
              try {
                waiting.ws.send(
                  JSON.stringify({
                    type: 'join_denied',
                    roomCode,
                    message: 'The host declined your request to join this meeting.',
                  })
                );
                waiting.ws.close(1008, 'Denied by host');
              } catch {}
            }
            sendToHost(room, {
              type: 'waiting_requests',
              waitingRequests: serializeWaitingPeers(room),
            });
            sendToHost(room, {
              type: 'denied_list',
              deniedList: serializeDeniedList(room),
            });
          }
          return;
        }

        if (msg.type === 'host_remove_participant' && msg.targetClientId) {
          const targetId = String(msg.targetClientId);
          if (targetId === clientId) return;
          const target = room.participants.get(targetId);
          if (target) {
            room.participants.delete(targetId);
            room.deniedKeys.set(target.guestKey, {
              guestKey: target.guestKey,
              name: target.name,
              deniedAt: new Date().toISOString(),
            });
            if (target.ws.readyState === WebSocket.OPEN) {
              try {
                target.ws.send(
                  JSON.stringify({
                    type: 'removed_from_room',
                    roomCode,
                    message: 'You were removed from this meeting by the host.',
                  })
                );
                target.ws.close(1008, 'Removed by host');
              } catch {}
            }
            broadcastToRoom(room, { type: 'peer_left', peerId: targetId });
            broadcastToRoom(room, { type: 'presence', participants: serializePresence(room) });
            sendToHost(room, {
              type: 'denied_list',
              deniedList: serializeDeniedList(room),
            });
          }
          return;
        }

        if (msg.type === 'host_unblock_denied' && msg.guestKey) {
          room.deniedKeys.delete(String(msg.guestKey));
          sendToHost(room, {
            type: 'denied_list',
            deniedList: serializeDeniedList(room),
          });
          return;
        }
      }

      // Only admitted participants can send room state, chat, reactions, or WebRTC signals
      if (!room.participants.has(clientId)) {
        return;
      }

      if (msg.type === 'sync_nodes' && Array.isArray(msg.nodes)) {
        room.nodes = msg.nodes.slice(0, 120);
        broadcastToRoom(room, { type: 'nodes_update', nodes: room.nodes, senderId: clientId }, clientId);
      } else if (msg.type === 'sync_slides' && Array.isArray(msg.slides)) {
        room.slides = msg.slides.slice(0, 40);
        broadcastToRoom(room, { type: 'slides_update', slides: room.slides, senderId: clientId }, clientId);
      } else if (msg.type === 'add_note' && msg.note) {
        room.meetingNotes = [msg.note, ...room.meetingNotes].slice(0, 150);
        broadcastToRoom(room, { type: 'notes_update', meetingNotes: room.meetingNotes, senderId: clientId }, clientId);
      } else if (msg.type === 'cursor_ping') {
        broadcastToRoom(room, { type: 'cursor_ping', clientId, name, color, x: msg.x, y: msg.y }, clientId);
      } else if (msg.type === 'media_state') {
        const me = room.participants.get(clientId);
        if (me) {
          if (typeof msg.micOn === 'boolean') me.micOn = msg.micOn;
          if (typeof msg.camOn === 'boolean') me.camOn = msg.camOn;
          if (typeof msg.screenOn === 'boolean') me.screenOn = msg.screenOn;
          if (typeof msg.handRaised === 'boolean') me.handRaised = msg.handRaised;
          broadcastToRoom(room, {
            type: 'presence',
            participants: serializePresence(room),
          });
        }
      } else if (msg.type === 'hand_state') {
        const me = room.participants.get(clientId);
        if (me && typeof msg.handRaised === 'boolean') {
          me.handRaised = msg.handRaised;
          broadcastToRoom(room, {
            type: 'presence',
            participants: serializePresence(room),
          });
        }
      } else if (msg.type === 'room_reaction' && typeof msg.emoji === 'string') {
        const cleanEmoji = msg.emoji.slice(0, 12);
        broadcastToRoom(room, {
          type: 'room_reaction',
          id: cryptoSecureId('react_', 4),
          clientId,
          senderName: name,
          emoji: cleanEmoji,
        });
      } else if (msg.type === 'room_chat' && typeof msg.text === 'string') {
        const cleanText = msg.text.trim().slice(0, 600);
        if (cleanText) {
          const entry = {
            id: cryptoSecureId('chat_', 4),
            clientId,
            senderName: name,
            senderColor: color,
            text: cleanText,
            createdAt: new Date().toISOString(),
          };
          room.chatMessages = [...room.chatMessages, entry].slice(-100);
          broadcastToRoom(room, {
            type: 'room_chat_message',
            message: entry,
          });
        }
      } else if (msg.type === 'rtc_offer' || msg.type === 'rtc_answer' || msg.type === 'rtc_ice') {
        const targetPeerId = String(msg.targetPeerId || '');
        const target = room.participants.get(targetPeerId);
        if (target && target.ws.readyState === WebSocket.OPEN) {
          target.ws.send(JSON.stringify({
            type: msg.type,
            fromPeerId: clientId,
            fromName: name,
            fromRole: role,
            fromColor: color,
            sdp: msg.sdp,
            candidate: msg.candidate,
          }));
        }
      }
    } catch {}
  });

  const cleanupPeer = () => {
    if (!room) return;
    const wasWaiting = room.waitingPeers.delete(clientId);
    if (wasWaiting) {
      sendToHost(room, {
        type: 'waiting_requests',
        waitingRequests: serializeWaitingPeers(room),
      });
    }

    const wasAdmitted = room.participants.delete(clientId);
    if (room.hostClientId === clientId) {
      room.hostClientId = null;
      // Inform waiting peers that host stepped out
      room.waitingPeers.forEach((w) => {
        if (w.ws.readyState === WebSocket.OPEN) {
          try {
            w.ws.send(
              JSON.stringify({
                type: 'waiting_approval',
                clientId: w.clientId,
                roomCode,
                hostPresent: false,
                message: 'Waiting for the host to return and admit you...',
              })
            );
          } catch {}
        }
      });
    }

    if (wasAdmitted) {
      broadcastToRoom(room, { type: 'peer_left', peerId: clientId });
      broadcastToRoom(room, {
        type: 'presence',
        participants: serializePresence(room),
      });
    }

    if (
      room.participants.size === 0 &&
      room.waitingPeers.size === 0 &&
      room.nodes.length === 0 &&
      room.slides.length === 0 &&
      room.meetingNotes.length === 0 &&
      room.chatMessages.length === 0
    ) {
      activeCollabRooms.delete(roomCode);
    }
  };

  clientWs.on('close', cleanupPeer);
  clientWs.on('error', (err: any) => {
    recordFailure('error', 'WebSockets', `/api/collab-room (${roomCode})`, 500, err?.message || 'Collab WebSocket error');
    cleanupPeer();
  });
});

// ==========================================
// 12A-B. USER ACCESS CONTROL API (REVOKE & BLOCK)
// ==========================================
app.get('/api/access/status', async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    return res.json({ status: 'active', revokedAfterMs: 0 });
  }
  const verified = await verifyFirebaseUserToken(req);
  if (!verified.ok || !verified.uid) {
    return res.json({ status: 'active', revokedAfterMs: 0 });
  }
  if (verified.email === PLATFORM_OWNER_EMAIL) {
    return res.json({ status: 'active', revokedAfterMs: 0 });
  }
  const rec = findUserAccessRecord(verified.uid, verified.email);
  if (!rec) {
    return res.json({ status: 'active', revokedAfterMs: 0 });
  }
  if (rec.status === 'revoked') {
    const tokenIssuedMs = verified.authTimeMs || verified.iatMs || 0;
    if (tokenIssuedMs && tokenIssuedMs >= rec.revokedAfterMs) {
      return res.json({ status: 'active', revokedAfterMs: rec.revokedAfterMs });
    }
  }
  return res.json({
    status: rec.status,
    revokedAfterMs: rec.revokedAfterMs,
    reason: rec.reason || '',
    updatedAt: rec.updatedAt,
  });
});

app.get('/api/admin/user-access', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  return res.json({ records: Array.from(runtimeUserAccessMap.values()) });
});

app.post('/api/admin/user-access', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const { action, userId, email, displayName, reason } = req.body || {};
  const cleanUid = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 254);

  if (!cleanUid && !cleanEmail) {
    return res.status(400).json({ error: 'Provide either a user UID or email address.' });
  }
  if (cleanEmail === PLATFORM_OWNER_EMAIL || (authCheck.uid && cleanUid === authCheck.uid)) {
    return res.status(400).json({ error: 'The platform owner account cannot be blocked or revoked.' });
  }

  const key = cleanUid || `email_${cleanEmail.replace(/[^a-z0-9_-]/g, '_').slice(0, 96)}`;
  const nowIso = new Date().toISOString();
  const existing = findUserAccessRecord(cleanUid || key, cleanEmail);

  let nextStatus: 'active' | 'revoked' | 'blocked' = 'active';
  if (action === 'block') nextStatus = 'blocked';
  else if (action === 'revoke') nextStatus = 'revoked';
  else if (action === 'unblock') nextStatus = 'active';
  else {
    return res.status(400).json({ error: 'Invalid access action. Expected block, unblock or revoke.' });
  }

  const record: ServerUserAccessRecord = {
    userId: cleanUid || existing?.userId || key,
    email: cleanEmail || existing?.email || '',
    displayName: String(displayName || existing?.displayName || '').slice(0, 120),
    status: nextStatus,
    revokedAfterMs: nextStatus === 'active' ? existing?.revokedAfterMs || 0 : Date.now(),
    reason: String(reason || (nextStatus === 'blocked' ? 'Blocked by platform administrator.' : nextStatus === 'revoked' ? 'Session revoked by platform administrator.' : '')).slice(0, 300),
    updatedBy: authCheck.uid || 'admin',
    updatedAt: nowIso,
  };

  if (nextStatus === 'active') {
    runtimeUserAccessMap.delete(record.userId);
    if (existing?.userId && existing.userId !== record.userId) {
      runtimeUserAccessMap.delete(existing.userId);
    }
  } else {
    runtimeUserAccessMap.set(record.userId, record);
    terminateBlockedUserInRooms(record.userId, record.email, nextStatus === 'blocked' ? 'blocked' : 'revoked');
  }
  saveUserAccessStore();

  return res.json({
    ok: true,
    record,
    message:
      nextStatus === 'blocked'
        ? `Blocked ${record.email || record.userId} across the app.`
        : nextStatus === 'revoked'
        ? `Revoked active sessions for ${record.email || record.userId}.`
        : `Restored access for ${record.email || record.userId}.`,
  });
});

// ==========================================
// 12B. ADMIN OPERATIONS, SYSTEM STATE & INCIDENT CONTROL API
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    status: 'operational',
  });
});

app.post('/api/ops/report-error', (req, res) => {
  const { subsystem, source, message, severity } = req.body || {};
  if (!message) {
    return res.status(400).json({ error: 'Missing error message' });
  }
  recordFailure(
    severity === 'critical' || severity === 'warning' ? severity : 'error',
    (['AI', 'Payments', 'Markets', 'WebSockets', 'Auth', 'Client', 'Server'].includes(subsystem) ? subsystem : 'Client') as IncidentSubsystem,
    sanitizePublicError(String(source || 'Browser Runtime'), 'Browser Runtime').slice(0, 120),
    0,
    sanitizePublicError(String(message), 'Client error').slice(0, 240)
  );
  res.json({ ok: true });
});

app.get('/api/admin/system-state', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }

  const mem = process.memoryUsage();
  const apiMetrics = Array.from(apiMetricsMap.values()).map((m) => ({
    ...m,
    avgLatencyMs: m.totalCalls > 0 ? Math.round(m.totalLatencyMs / m.totalCalls) : 0,
  }));

  const collabRooms = Array.from(activeCollabRooms.values()).map((room) => ({
    roomCode: room.roomCode,
    participantCount: room.participants.size,
    nodeCount: room.nodes.length,
    slideCount: room.slides.length,
    noteCount: room.meetingNotes.length,
    participants: serializePresence(room),
  }));

  res.json({
    server: {
      uptimeSec: Math.round((Date.now() - SERVER_BOOT_TIME) / 1000),
      nodeVersion: process.version,
      memoryRssMb: Math.round(mem.rss / 1048576),
      heapUsedMb: Math.round(mem.heapUsed / 1048576),
      aiKeyConfigured: Boolean(process.env.API_KEY || process.env.GEMINI_API_KEY),
      firebaseKeyConfigured: Boolean(FIREBASE_WEB_API_KEY),
      quotaCooldownRemainingSec: Math.max(0, Math.ceil((quotaCooldownUntil - Date.now()) / 1000)),
      marketLastFetchAt: lastQuotesFetchAt ? new Date(lastQuotesFetchAt).toISOString() : null,
      marketSourceStatus: lastQuotesFetchAt ? 'Live Market + Crypto + RSS Feeds' : 'Baseline Initializing',
    },
    serviceControls,
    apiMetrics,
    rateLimits: {
      autoScaleEnabled: true,
      thresholdPct: Math.round(ADAPTIVE_THRESHOLD * 100),
      tiers: Array.from(rateLimitTierSummary.values()),
    },
    webSockets: {
      liveVoiceClients: wss.clients.size,
      marketStreamClients: marketWss.clients.size,
      collabTotalClients: collabRooms.reduce((sum, r) => sum + r.participantCount, 0),
      activeCollabRooms: collabRooms,
    },
    runtimeStores: {
      paymentIntentsCount: runtimePaymentIntents.size,
      paymentsLedgerCount: runtimePaymentsLedger.length,
      analyticsEventsCount: runtimeAnalyticsEvents.length,
      organizationsCount: runtimeOrganizations.length,
      marketCompaniesCached: liveMarketState.listedCompanies.length,
      marketNewsCached: liveMarketState.news.length,
      payoutConfigured: Boolean(runtimePayoutConfig.upiId || runtimePayoutConfig.accountNumber),
      payoutPayeeName: runtimePayoutConfig.payeeName || null,
      payoutUpiId: runtimePayoutConfig.upiId || null,
    },
    incidents: runtimeIncidents,
  });
});

app.post('/api/admin/service-controls', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const body = req.body || {};
  (['aiVision', 'aiAssistant', 'paymentsGateway', 'marketStream', 'collabRooms', 'liveVoice'] as const).forEach((k) => {
    if (typeof body[k] === 'boolean') {
      serviceControls[k] = body[k];
    }
  });
  if (typeof body.maintenanceBanner === 'string') {
    serviceControls.maintenanceBanner = body.maintenanceBanner.trim().slice(0, 240);
  }
  serviceControls.updatedAt = new Date().toISOString();
  res.json({ ok: true, serviceControls });
});

app.post('/api/admin/actions', async (req, res) => {
  const authCheck = await verifyAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status || 403).json({ error: authCheck.error });
  }
  const { action, roomCode, clientId, incidentId, message } = req.body || {};

  if (action === 'reset_ai_cooldown') {
    quotaCooldownUntil = 0;
    return res.json({ ok: true, message: 'AI quota cooldown reset.' });
  }
  if (action === 'flush_market_cache') {
    await refreshLiveMarketState(true);
    return res.json({ ok: true, message: 'Live market & news cache refreshed.' });
  }
  if (action === 'clear_expired_intents') {
    const cutoff = Date.now() - 60 * 60 * 1000;
    let cleared = 0;
    runtimePaymentIntents.forEach((intent, key) => {
      const created = Date.parse(intent.createdAt || '') || 0;
      if (intent.status !== 'succeeded' && created < cutoff) {
        runtimePaymentIntents.delete(key);
        cleared += 1;
      }
    });
    return res.json({ ok: true, message: `Cleared ${cleared} expired payment intents.` });
  }
  if (action === 'ack_incident' && incidentId) {
    const inc = runtimeIncidents.find((i) => i.id === incidentId);
    if (inc) inc.status = 'acknowledged';
    return res.json({ ok: true });
  }
  if (action === 'resolve_incident' && incidentId) {
    const inc = runtimeIncidents.find((i) => i.id === incidentId);
    if (inc) inc.status = 'resolved';
    return res.json({ ok: true });
  }
  if (action === 'clear_resolved_incidents') {
    for (let i = runtimeIncidents.length - 1; i >= 0; i--) {
      if (runtimeIncidents[i].status === 'resolved') {
        runtimeIncidents.splice(i, 1);
      }
    }
    return res.json({ ok: true });
  }
  if (action === 'close_collab_room' && roomCode) {
    const code = String(roomCode).toUpperCase();
    const room = activeCollabRooms.get(code);
    if (room) {
      room.participants.forEach((p) => {
        if (p.ws.readyState === WebSocket.OPEN) {
          try {
            p.ws.send(JSON.stringify({ type: 'admin_room_closed', message: 'This collaboration room was closed by an administrator.' }));
            p.ws.close(1000, 'Closed by administrator');
          } catch {}
        }
      });
      activeCollabRooms.delete(code);
    }
    return res.json({ ok: true, message: `Closed room ${code}.` });
  }
  if (action === 'kick_room_participant' && roomCode && clientId) {
    const code = String(roomCode).toUpperCase();
    const room = activeCollabRooms.get(code);
    const target = room?.participants.get(String(clientId));
    if (room && target) {
      try {
        target.ws.send(JSON.stringify({ type: 'admin_room_closed', message: 'You were removed from this room by an administrator.' }));
        target.ws.close(1000, 'Removed by administrator');
      } catch {}
      room.participants.delete(String(clientId));
      broadcastToRoom(room, { type: 'presence', participants: serializePresence(room) });
    }
    return res.json({ ok: true });
  }
  if (action === 'broadcast_room_message' && message) {
    const cleanMsg = String(message).trim().slice(0, 300);
    const targetCode = String(roomCode || 'ALL').toUpperCase();
    activeCollabRooms.forEach((room, code) => {
      if (targetCode === 'ALL' || code === targetCode) {
        broadcastToRoom(room, { type: 'admin_notice', message: cleanMsg });
      }
    });
    return res.json({ ok: true, message: 'Broadcast delivered.' });
  }

  return res.status(400).json({ error: 'Unknown or incomplete admin action.' });
});

const wsRateBuckets = new Map<string, number[]>();
const wsActiveConnectionsPerIp = new Map<string, number>();

function resolveUpgradeClientIp(request: http.IncomingMessage): string {
  const forwarded = String(request.headers['x-forwarded-for'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const ip = (forwarded.length > 0 ? forwarded[0] : request.socket?.remoteAddress || 'unknown')
    .replace(/^::ffff:/, '')
    .trim();
  return ip || 'unknown';
}

const WS_BASE_UPGRADE_RATE = 1_500;
const WS_MAX_UPGRADE_RATE = 24_000;
const WS_BASE_CONCURRENT_PER_IP = 250;
const WS_MAX_CONCURRENT_PER_IP = 2_000;

rateLimitTierSummary.set('ws_upgrades', {
  bucketName: 'ws_upgrades',
  baseLimit: WS_BASE_UPGRADE_RATE,
  maxLimit: WS_MAX_UPGRADE_RATE,
  peakLimit: WS_BASE_UPGRADE_RATE,
  windowMs: 60_000,
  scaleEvents: 0,
});
rateLimitTierSummary.set('ws_concurrent', {
  bucketName: 'ws_concurrent',
  baseLimit: WS_BASE_CONCURRENT_PER_IP,
  maxLimit: WS_MAX_CONCURRENT_PER_IP,
  peakLimit: WS_BASE_CONCURRENT_PER_IP,
  windowMs: 60_000,
  scaleEvents: 0,
});

function consumeWsUpgradeSlot(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - 60_000;
  const stamps = (wsRateBuckets.get(ip) || []).filter((ts) => ts > cutoff);
  const { limit: effectiveUpgradeLimit } = resolveAdaptiveLimit(
    `ws_upgrades:${ip}`,
    'ws_upgrades',
    WS_BASE_UPGRADE_RATE,
    WS_MAX_UPGRADE_RATE,
    stamps.length,
    now
  );
  if (stamps.length >= effectiveUpgradeLimit) {
    return false;
  }
  const active = wsActiveConnectionsPerIp.get(ip) || 0;
  const { limit: effectiveConcurrentLimit } = resolveAdaptiveLimit(
    `ws_concurrent:${ip}`,
    'ws_concurrent',
    WS_BASE_CONCURRENT_PER_IP,
    WS_MAX_CONCURRENT_PER_IP,
    active,
    now
  );
  if (active >= effectiveConcurrentLimit) {
    return false;
  }
  stamps.push(now);
  wsRateBuckets.set(ip, stamps);
  wsActiveConnectionsPerIp.set(ip, active + 1);
  if (wsRateBuckets.size > ADAPTIVE_MAX_ENTRIES) {
    for (const [k, hist] of wsRateBuckets.entries()) {
      if (!hist.some((ts) => ts > cutoff)) wsRateBuckets.delete(k);
    }
  }
  return true;
}

function releaseWsSlot(ip: string, ws: WebSocket) {
  let released = false;
  const decrement = () => {
    if (released) return;
    released = true;
    const cur = wsActiveConnectionsPerIp.get(ip) || 0;
    if (cur <= 1) wsActiveConnectionsPerIp.delete(ip);
    else wsActiveConnectionsPerIp.set(ip, cur - 1);
  };
  ws.on('close', decrement);
  ws.on('error', decrement);
}

server.on('upgrade', (request, socket, head) => {
  const { pathname } = new URL(request.url || '', `http://${request.headers.host || 'localhost'}`);
  if (pathname !== '/api/live' && pathname !== '/api/market-stream' && pathname !== '/api/collab-room') {
    socket.destroy();
    return;
  }

  const originHeader = typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
  const hostHeader = typeof request.headers.host === 'string' ? request.headers.host : undefined;
  if (originHeader && !isAllowedCorsOrigin(originHeader, hostHeader)) {
    try {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    } catch {}
    socket.destroy();
    return;
  }

  const isServiceEnabled =
    (pathname === '/api/live' && serviceControls.liveVoice) ||
    (pathname === '/api/market-stream' && serviceControls.marketStream) ||
    (pathname === '/api/collab-room' && serviceControls.collabRooms);
  if (!isServiceEnabled) {
    socket.destroy();
    return;
  }

  const clientIp = resolveUpgradeClientIp(request);
  if (!consumeWsUpgradeSlot(clientIp)) {
    try {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nRetry-After: 3\r\nConnection: close\r\n\r\n');
    } catch {}
    socket.destroy();
    return;
  }

  if (pathname === '/api/live') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      releaseWsSlot(clientIp, ws);
      wss.emit('connection', ws, request);
    });
  } else if (pathname === '/api/market-stream') {
    marketWss.handleUpgrade(request, socket, head, (ws) => {
      releaseWsSlot(clientIp, ws);
      marketWss.emit('connection', ws, request);
    });
  } else if (pathname === '/api/collab-room') {
    collabWss.handleUpgrade(request, socket, head, (ws) => {
      releaseWsSlot(clientIp, ws);
      collabWss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

// ==========================================
// 13. VITE MIDDLEWARE / STATIC ASSET SERVING + BULLETPROOF SPA FALLBACKS
// ==========================================
const isProduction = process.env.NODE_ENV === 'production';

wss.on('error', (err) => {
  console.error('[Live Voice WSS Error]', err);
});
marketWss.on('error', (err) => {
  console.error('[Market Stream WSS Error]', err);
});
collabWss.on('error', (err) => {
  console.error('[Collab Room WSS Error]', err);
});
server.on('error', (err) => {
  console.error('[Liddy HTTP Server Error]', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Liddy Server] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Liddy Server] Uncaught exception:', err);
});

async function startServer() {
  // Always return JSON 404 for unknown /api/* routes instead of HTML fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // When HMR is disabled inside AI Studio preview iframes, intercept /@vite/client so Vite
    // never attempts failing WebSocket connections to port 24678 or throws unhandled rejections.
    app.get('/@vite/client', (_req, res) => {
      res
        .status(200)
        .set({ 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' })
        .end(`
const sheetsMap = new Map();
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(id) { return id; }
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    // Guarantee shared invite links and deep routes always resolve to SPA HTML cleanly
    let cachedRawIndexHtml = '';
    let cachedRawIndexMtime = 0;
    const templatePath = path.resolve(__dirname, 'index.html');
    app.get(
      ['/', '/in', '/in/{*splat}', '/intl', '/intl/{*splat}', '/pricing', '/workspace', '/workspace/{*splat}', '/join', '/join/{*splat}', '/admin', '/admin/{*splat}'],
      async (req, res, next) => {
        try {
          const stat = fs.statSync(templatePath);
          if (!cachedRawIndexHtml || stat.mtimeMs !== cachedRawIndexMtime) {
            cachedRawIndexHtml = fs.readFileSync(templatePath, 'utf-8');
            cachedRawIndexMtime = stat.mtimeMs;
          }
          const transformed = await vite.transformIndexHtml(req.path, cachedRawIndexHtml);
          res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
        } catch (e) {
          next(e);
        }
      }
    );

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const fallbackIndex = fs.existsSync(path.join(distDir, 'index.html'))
      ? path.join(distDir, 'index.html')
      : path.resolve(__dirname, 'index.html');

    app.use(express.static(distDir));
    app.get(
      ['/', '/in', '/in/{*splat}', '/intl', '/intl/{*splat}', '/pricing', '/workspace', '/workspace/{*splat}', '/join', '/join/{*splat}', '/admin', '/admin/{*splat}'],
      (_req, res) => {
        res.sendFile(fallbackIndex);
      }
    );
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(fallbackIndex);
    });
  }

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (res.headersSent) return;
    res.status(status).json({ error: sanitizePublicError(err, 'An unexpected server error occurred.') });
  });

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Liddy Server] Listening on http://0.0.0.0:${PORT} (Production: ${isProduction})`);
    // Warm up live market snapshot and RSS news feed non-blocking on boot
    refreshLiveMarketState(true).catch(() => {});
  });
}

startServer().catch((err) => {
  console.error('[Liddy Server] Fatal startup error:', err);
});
