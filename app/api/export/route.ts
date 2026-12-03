import { NextRequest, NextResponse } from 'next/server';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { fail, guard } from '@/lib/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function safeName(value: string) {
  return value.replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'ai-ni-ralph-output';
}

function markdownRows(content: string): string[][] {
  const lines = content.split(/\r?\n/);
  const tableRows = lines.filter((line) => /^\s*\|.*\|\s*$/.test(line) && !/^\s*\|?\s*:?-{3,}/.test(line));
  if (tableRows.length) {
    return tableRows.map((line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim().replace(/\\\\\|/g, '|')));
  }
  return [['Content'], ...lines.map((line) => [line])];
}

export async function POST(req: NextRequest) {
  const blocked = guard(req); if (blocked) return blocked;
  let body: any;
  try { body = await req.json(); } catch { return fail(400, 'Invalid request body.'); }
  const content = typeof body?.content === 'string' ? body.content : '';
  const format = String(body?.format || '').toLowerCase();
  const title = safeName(String(body?.title || 'ai-ni-ralph-output'));
  if (!content.trim()) return fail(400, 'There is no content to export.');
  if (content.length > 200000) return fail(413, 'Content is too large to export.');
  try {
    if (format === 'pdf') {
      const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: title } });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      const done = new Promise<Buffer>((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
      });
      doc.font('Helvetica-Bold').fontSize(18).text(title.replace(/-/g, ' '), { paragraphGap: 12 });
      doc.font('Helvetica').fontSize(10).text(content.replace(/[`*_#]/g, '').replace(/\|/g, '  |  '), { lineGap: 3 });
      doc.end();
      const buffer = await done;
      return new NextResponse(new Uint8Array(buffer), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${title}.pdf"` } });
    }
    if (format === 'docx') {
      const paragraphs = content.split(/\r?\n/).map((line: string) => new Paragraph({
        children: [new TextRun({ text: line.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').replace(/`/g, '') || ' ', bold: /^#{1,2}\s/.test(line) })],
        spacing: { after: 120 },
      }));
      const doc = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun({ text: title.replace(/-/g, ' '), bold: true, size: 32 })] }), ...paragraphs] }] });
      const buffer = await Packer.toBuffer(doc);
      return new NextResponse(new Uint8Array(buffer), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': `attachment; filename="${title}.docx"` } });
    }
    if (format === 'xlsx') {
      const rows = markdownRows(content);
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(workbook, sheet, 'AI Output');
      const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
      return new NextResponse(new Uint8Array(buffer), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${title}.xlsx"` } });
    }
    return fail(400, 'Choose PDF, DOCX, or XLSX.');
  } catch (error: any) {
    console.error('[export]', error?.message || error);
    return fail(500, 'Could not create that file.');
  }
}
