import { NextRequest, NextResponse } from 'next/server';
import { fail, guard, kunavo } from '@/lib/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 600;
export async function POST(req: NextRequest) {
  const blocked = guard(req); if (blocked) return blocked;
  let body: any; try { body = await req.json(); } catch { return fail(400, 'Invalid request body.'); }
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return fail(400, 'Enter a video prompt.');
  try {
    const res = await kunavo('/video/generations', { method: 'POST', body: JSON.stringify({ model: process.env.KUNAVO_VIDEO_MODEL || 'grok-imagine-video-1-5', prompt, duration: body.duration || 5, aspect_ratio: body.aspect_ratio || '16:9' }) });
    const raw = await res.text(); let data: any = {}; try { data = JSON.parse(raw); } catch {}
    if (!res.ok) { console.error('[video generation]', res.status, raw.slice(0, 500)); return fail(res.status === 429 ? 429 : 502, data?.error?.message || `Video generation failed (${res.status}). Check whether the selected model is enabled for this Kunavo account.`); }
    const url = data?.data?.[0]?.url;
    if (typeof url !== 'string') return fail(502, 'The video service returned no video URL.');
    return NextResponse.json({ url });
  } catch (e: any) { return fail(504, e?.name === 'AbortError' ? 'Video generation timed out.' : e?.message || 'Could not reach video service.'); }
}
