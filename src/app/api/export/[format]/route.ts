import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { buildReportDocxBuffer } from '@/lib/exportDocx';
import { buildPdfFromJpegPages, type PdfPageInput } from '@/lib/exportPdf';
import { buildReportXlsxBuffer } from '@/lib/exportXlsx';
import type { GeneralTolerancePreset, Part, Revision, ToolDefinition } from '@/types/fai';
import type { FaiHistoryEntry } from '@/types/fai';

interface ExportReportBody {
  part: Part;
  rev: Revision;
  preset?: GeneralTolerancePreset | null;
  tools?: ToolDefinition[];
  reportKey?: string;
  legacyJudgment?: boolean;
  history?: FaiHistoryEntry[];
  historyNotes?: string;
  moldNo?: string;
  moldCave?: string;
  pages?: PdfPageInput[];
}

const MIME_MAP: Record<string, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

export async function POST(
  request: Request,
  context: { params: Promise<{ format: string }> }
): Promise<NextResponse> {
  try {
    const requestStartedAt = performance.now();
    const { format } = await context.params;
    const ext = format.toLowerCase();
    if (!MIME_MAP[ext]) {
      return NextResponse.json({ error: '不支援的匯出格式' }, { status: 400 });
    }

    const contentType = request.headers.get('content-type') || '';
    let body: ExportReportBody;
    if (ext === 'pdf' && contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const metadata = formData.get('metadata');
      if (typeof metadata !== 'string') {
        return NextResponse.json({ error: '缺少 PDF 報告資料' }, { status: 400 });
      }
      const report = JSON.parse(metadata) as Omit<ExportReportBody, 'pages'>;
      const pages: PdfPageInput[] = [];
      for (let index = 0; ; index++) {
        const file = formData.get(`page_${index}`);
        if (!(file instanceof File)) break;
        pages.push({
          data: Buffer.from(await file.arrayBuffer()),
          width: Number(formData.get(`width_${index}`)) || 1200,
          height: Number(formData.get(`height_${index}`)) || 1697,
        });
      }
      body = { ...report, pages };
    } else {
      const legacyBody = (await request.json()) as Omit<ExportReportBody, 'pages'> & {
        pages?: Array<{ dataUrl: string; width: number; height: number }>;
      };
      body = {
        ...legacyBody,
        pages: legacyBody.pages?.map((page) => ({
          data: Buffer.from(page.dataUrl.replace(/^data:image\/\w+;base64,/, ''), 'base64'),
          width: page.width,
          height: page.height,
        })),
      };
    }
    const bodyParsedAt = performance.now();
    if (!body?.part || !body?.rev) {
      return NextResponse.json({ error: '缺少品號或版次資料' }, { status: 400 });
    }

    let outBuffer: Buffer;
    if (ext === 'pdf') {
      if (!Array.isArray(body.pages) || body.pages.length === 0) {
        return NextResponse.json({ error: '缺少 PDF 圖面頁面資料' }, { status: 400 });
      }
      outBuffer = buildPdfFromJpegPages(body.pages);
    } else if (ext === 'docx') {
      outBuffer = buildReportDocxBuffer(body.part, body.rev, body.preset, body.tools, body.legacyJudgment === true, body.history, body.historyNotes, body.moldNo, body.moldCave);
    } else {
      outBuffer = await buildReportXlsxBuffer(body.part, body.rev, body.preset, body.tools, body.legacyJudgment === true, body.history, body.historyNotes, body.moldNo, body.moldCave);
    }
    const generatedAt = performance.now();

    const exportsDir = path.join(process.cwd(), 'exports');
    await fs.mkdir(exportsDir, { recursive: true });
    const prefix = ext === 'pdf' ? 'FAI球標圖面' : 'FAI報告';
    const partLabel = body.part.partNo || body.part.partName || 'Part';
    const reportKey = typeof body.reportKey === 'string' ? body.reportKey.slice(0, 48) : '';
    const fileName = `${prefix}_${partLabel}_${body.rev.revCode || 'Rev'}${reportKey}.${ext}`.replace(
      /[\\/:*?"<>|]/g,
      '_'
    );
    await fs.writeFile(path.join(exportsDir, fileName), outBuffer);
    const savedAt = performance.now();

    return new NextResponse(new Uint8Array(outBuffer), {
      status: 200,
      headers: {
        'Content-Type': MIME_MAP[ext],
        'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
        'Server-Timing': [
          `parse;dur=${(bodyParsedAt - requestStartedAt).toFixed(1)}`,
          `generate;dur=${(generatedAt - bodyParsedAt).toFixed(1)}`,
          `save;dur=${(savedAt - generatedAt).toFixed(1)}`,
          `total;dur=${(savedAt - requestStartedAt).toFixed(1)}`,
        ].join(', '),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '匯出失敗';
    console.error('POST /api/export error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
