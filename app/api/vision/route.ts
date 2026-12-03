import { NextRequest, NextResponse } from 'next/server';
import { fail, guard } from '@/lib/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SYSTEM = 'You are AI ni Ralph, a helpful personal assistant. Answer clearly in Markdown. Reply in the language the user writes in.';

export async function POST(req: NextRequest) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const useKunavo = !process.env.VISION_API_KEY && !!process.env.KUNAVO_API_KEY;
  const key = useKunavo ? process.env.KUNAVO_API_KEY : process.env.VISION_API_KEY;
  const base = useKunavo ? process.env.KUNAVO_BASE_URL : process.env.VISION_BASE_URL;
  const model = useKunavo ? (process.env.KUNAVO_VISION_MODEL || 'claude-haiku-5-5') : process.env.VISION_MODEL;
  if (!key || !base || !model) return fail(501, 'Image understanding is not set up on this server.');
  let body: any;
  try { body = await req.json(); } catch { return fail(400, 'Invalid request body.'); }
  const msgs: { role: string; content: string }[] = Array.isArray(body?.messages) ? body.messages : [];
  const images: string[] = Array.isArray(body?.images) ? body.images : [];
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== 'user' || typeof last.content !== 'string') return fail(400, 'Message is empty.');
  if (images.length < 1 || images.length > 4) return fail(400, 'Attach between 1 and 4 images.');
  for (const u of images) {
    if (typeof u !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(u)) return fail(400, 'Unsupported image format. Use PNG, JPG or WEBP.');
    if (u.length > 5_500_000) return fail(413, 'An image is too large.');
  }
  const budget = Number(process.env.MAX_CONTEXT_CHARS || 12000);
  const hist: { role: string; content: string }[] = [];
  let used = 0;
  for (let i = msgs.length - 2; i >= 0; i--) {
    const m = msgs[i];
    if (typeof m?.content !== 'string' || (m.role !== 'user' && m.role !== 'assistant')) continue;
    if (used + m.content.length > budget) break;
    used += m.content.length; hist.unshift({ role: m.role, content: m.content });
  }
  const messages = [
    { role: 'system', content: SYSTEM }, ...hist,
    { role: 'user', content: [{ type: 'text', text: last.content.slice(0, 8000) }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))] },
  ];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch(base.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST', signal: ctl.signal, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages }),
    });
    const raw = await res.text();
    let data: any = {};
    try { data = JSON.parse(raw); } catch {}
    if (!res.ok) {
      console.error('[vision]', res.status, raw.slice(0, 500));
      if (res.status === 401 || res.status === 403) return fail(502, 'The image service rejected the server credentials.');
      if (res.status === 429) return fail(429, 'The image service is busy. Try again shortly.');
      return fail(502, `The image service returned an error (${res.status}).`);
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content) return fail(502, 'The image service returned an empty response.');
    return NextResponse.json({ content });
  } catch (e: any) {
    return fail(504, e?.name === 'AbortError' ? 'The image service timed out.' : 'Could not reach the image service.');
  } finally { clearTimeout(timer); }
}
