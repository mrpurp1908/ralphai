import { NextRequest, NextResponse } from 'next/server';

export const fail = (status: number, error: string) => NextResponse.json({ error }, { status });
const hits = new Map<string, number[]>();
const daily = { day: '', n: 0 };

// Same-origin check + per-IP rate limit + daily cap, to protect credits.
export function guard(req: NextRequest): NextResponse | null {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) return fail(403, 'Cross-origin requests are not allowed.');
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= Number(process.env.RATE_LIMIT_PER_MIN || 15)) return fail(429, 'Too many requests. Wait a minute and try again.');
  const today = new Date().toISOString().slice(0, 10);
  if (daily.day !== today) { daily.day = today; daily.n = 0; }
  if (daily.n >= Number(process.env.MAX_REQUESTS_PER_DAY || 300)) return fail(429, 'Daily request limit reached.');
  recent.push(now); hits.set(ip, recent); daily.n++;
  return null;
}

export async function iprog(path: string, init: RequestInit = {}) {
  const key = process.env.IPROG_API_KEY;
  if (!key) { console.error('IPROG_API_KEY is not set in .env.local'); throw new Error('The server is missing its AI configuration.'); };
  const base = (process.env.IPROG_BASE_URL || 'https://www.iprogai.com').replace(/\/$/, '');
  const auth: Record<string, string> = process.env.IPROG_AUTH_SCHEME === 'x-api-key'
    ? { 'x-api-key': key } : { Authorization: `Bearer ${key}` };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), Number(process.env.IPROG_TIMEOUT_MS || 60000));
  try {
    return await fetch(base + path, {
      ...init, signal: ctl.signal, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth },
    });
  } finally { clearTimeout(timer); }
}

export function upstreamError(status: number): NextResponse {
  if (status === 401) return fail(502, 'The AI service rejected the server credentials. Check the server configuration.');
  if (status === 402 || status === 403) return fail(402, 'The AI service refused the request. Credits may be used up.');
  if (status === 429) return fail(429, 'The AI service is busy. Try again shortly.');
  return fail(502, `The AI service is temporarily unavailable (${status}). Try again in a minute.`);
}


// Kunavo is the secondary provider for complex tasks and media generation.
export async function kunavo(path: string, init: RequestInit = {}) {
  const key = process.env.KUNAVO_API_KEY;
  if (!key) throw new Error('Kunavo is not configured. Set KUNAVO_API_KEY in .env.local.');
  const base = (process.env.KUNAVO_BASE_URL || 'https://api.kunavo.com/v1').replace(/\/$/, '');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), Number(process.env.KUNAVO_TIMEOUT_MS || 600000));
  try {
    return await fetch(base + path, {
      ...init, signal: ctl.signal, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${key}`, ...(init.headers || {}) },
    });
  } finally { clearTimeout(timer); }
}
