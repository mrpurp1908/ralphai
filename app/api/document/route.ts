import { NextRequest, NextResponse } from 'next/server';
import { fail, guard, kunavo } from '@/lib/server';
import type pdfParse from 'pdf-parse';
const pdf = require('pdf-parse/lib/pdf-parse.js') as typeof pdfParse;
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
export async function POST(req: NextRequest) {
  const blocked = guard(req); if (blocked) return blocked;
  try {
    const form = await req.formData();
    const file = form.get('file'); const question = String(form.get('question') || 'Analyze and summarize this document.');
    if (!file || typeof file === 'string') return fail(400, 'Attach a PDF, DOCX, or TXT file.');
    if (file.size > 15 * 1024 * 1024) return fail(413, 'Documents must be 15 MB or smaller.');
    const bytes = Buffer.from(await file.arrayBuffer()); let extracted = '';
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const parsed = await pdf(bytes); extracted = parsed.text;
    } else if (file.name.toLowerCase().endsWith('.docx')) {
      const parsed = await mammoth.extractRawText({ buffer: bytes }); extracted = parsed.value;
    } else if (file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')) {
      const workbook = XLSX.read(bytes, { type: 'buffer' });
      extracted = workbook.SheetNames.map((name) => {
        const sheet = workbook.Sheets[name];
        return `SHEET: ${name}\n${XLSX.utils.sheet_to_csv(sheet)}`;
      }).join('\n\n');
    } else if (file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt')) {
      extracted = bytes.toString('utf8');
    } else return fail(415, 'Supported document types: PDF, DOCX, XLSX, XLS, and TXT.');
    if (!extracted.trim()) return fail(422, 'No readable text was found. Scanned PDFs need OCR before analysis.');
    const content = extracted.slice(0, 100000);
    const res = await kunavo('/chat/completions', { method: 'POST', body: JSON.stringify({
      model: process.env.KUNAVO_FILE_MODEL || 'claude-haiku-5-5',
      messages: [
        { role: 'system', content: 'You are AI ni Ralph. Analyze only the provided document. Be accurate, cite page numbers only if supplied in extracted text, and clearly say when information is absent.' },
        { role: 'user', content: `File: ${file.name}\n\nUser request: ${question}\n\nDOCUMENT TEXT:\n${content}` }
      ], max_tokens: 6000
    }) });
    const raw = await res.text(); let data: any = {}; try { data = JSON.parse(raw); } catch {}
    const answer = data?.choices?.[0]?.message?.content;
    if (!res.ok || typeof answer !== 'string') { console.error('[document]', res.status, raw.slice(0, 500)); return fail(res.status === 429 ? 429 : 502, data?.error?.message || 'Kunavo could not analyze this document.'); }
    return NextResponse.json({ content: answer });
  } catch (e: any) { console.error('[document]', e?.message || e); return fail(500, 'Could not read this document.'); }
}
