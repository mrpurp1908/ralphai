import { NextRequest, NextResponse } from 'next/server';
import { fail, guard, iprog, kunavo, upstreamError } from '@/lib/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const blocked = guard(req);
  if (blocked) return blocked;
  let body: any;
  try { body = await req.json(); } catch { return fail(400, 'Invalid request body.'); }
  const msgs: { role: string; content: string }[] = Array.isArray(body?.messages) ? body.messages : [];
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== 'user' || typeof last.content !== 'string' || !last.content.trim()) return fail(400, 'Message is empty.');
  const latest = last.content.slice(0, 10000);
  // The text API takes one "prompt". First message goes as-is; follow-ups include recent history
  // (newest first, within a character budget) to limit token use.
  const budget = Number(process.env.MAX_CONTEXT_CHARS || 12000);
  const lines: string[] = [];
  let used = 0;
  for (let i = msgs.length - 2; i >= 0; i--) {
    const m = msgs[i];
    if (typeof m?.content !== 'string') continue;
    const line = `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`;
    if (used + line.length > budget) break;
    used += line.length; lines.unshift(line);
  }
  const prompt = lines.length
    ? `Previous conversation:\n${lines.join('\n')}\n\nContinue the conversation. Reply to the latest user message only.\nUser: ${latest}`
    : latest;
  // Complex work goes to Kunavo; everyday prompts keep using the existing iProg key.
  const complex = /\b(analy[sz]e|analysis|review|critique|compare|research|essay|report|proposal|chapter|thesis|codebase|debug|architecture|step[- ]by[- ]step|detailed|comprehensive|pdf|word|document|docx|xlsx|pptx)\b/i.test(latest)
    || latest.length > 1800;
  try {
    if (complex && process.env.KUNAVO_API_KEY) {
      const res = await kunavo('/chat/completions', {
        method: 'POST',
        body: JSON.stringify({
          model: process.env.KUNAVO_COMPLEX_MODEL || 'claude-sonnet-5',
          messages: [{ role: 'system', content: 'You are AI ni Ralph, a helpful personal assistant. Answer clearly in Markdown and reply in the language the user writes in.' }, ...msgs.slice(-12).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))],
          max_tokens: 4096,
        }),
      });
      const raw = await res.text(); let data: any = {}; try { data = JSON.parse(raw); } catch {}
      const content = data?.choices?.[0]?.message?.content;
      if (res.ok && typeof content === 'string' && content) return NextResponse.json({ content });
      console.error('[kunavo chat]', res.status, raw.slice(0, 500));
      // If Kunavo is unavailable, keep the original iProg path as a fallback.
    }
    const call = async () => {
      const res = await iprog('/api/v1/chat', { method: 'POST', body: JSON.stringify({ prompt }) });
      const raw = await res.text(); let data: any = {}; try { data = JSON.parse(raw); } catch {}
      return { res, raw, data };
    };
    let r = await call();
    if ([502, 503, 504].includes(r.res.status)) r = await call();
    if (!r.res.ok) { console.error('[chat]', r.res.status, r.raw.slice(0, 500)); return upstreamError(r.res.status); }
    if (typeof r.data.content !== 'string') { console.error('[chat] unexpected body', r.raw.slice(0, 500)); return fail(502, 'The AI service returned an unexpected response.'); }
    return NextResponse.json({ content: r.data.content });
  } catch (e: any) {
    console.error('[chat] exception', e?.message || e, e?.cause || '');
    if (e?.name === 'AbortError') return fail(504, 'The AI service timed out. Try again.');
    if (String(e?.message).includes('missing its AI configuration')) return fail(500, e.message);
    return fail(504, 'Could not reach the AI service.');
  }
}
