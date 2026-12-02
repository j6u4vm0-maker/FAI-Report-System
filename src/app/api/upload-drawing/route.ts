import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { NextResponse } from 'next/server';

const drawingsDir = path.join(process.cwd(), 'drawings');
const maxRequestBytes = 30 * 1024 * 1024;
const maxDrawingBytes = 20 * 1024 * 1024;
const runProcess = promisify(execFile);
let convertingPdf = false;

class DrawingError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

async function readUpload(request: Request): Promise<{ fileName: string; dataBase64: string }> {
  if (Number(request.headers.get('content-length')) > maxRequestBytes) throw new DrawingError('圖面檔案不可超過 20 MB。', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new DrawingError('缺少檔案內容。');
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxRequestBytes) {
        await reader.cancel();
        throw new DrawingError('圖面檔案不可超過 20 MB。', 413);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  let body: { fileName?: unknown; dataBase64?: unknown };
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new DrawingError('檔案內容格式錯誤。'); }
  if (typeof body?.fileName !== 'string' || typeof body.dataBase64 !== 'string' || !body.dataBase64) {
    throw new DrawingError('缺少檔案內容。');
  }
  return { fileName: body.fileName, dataBase64: body.dataBase64 };
}

function isValidDrawing(data: Buffer, ext: string): boolean {
  if (ext === '.pdf') return data.subarray(0, 5).toString('ascii') === '%PDF-';
  if (ext === '.png') return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return (ext === '.jpg' || ext === '.jpeg') && data.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
}

const drawingUrl = (name: string) => '/api/drawings/' + encodeURIComponent(name);

async function convertPdf(id: string, buffer: Buffer): Promise<{ pdfUrl: string; pages: string[]; drawingUrl: string }> {
  if (convertingPdf) throw new DrawingError('目前有圖面正在轉換，請稍後重試。', 429);
  convertingPdf = true;
  let temp: string | undefined;
  const written: string[] = [];
  try {
    temp = await fs.mkdtemp(path.join(os.tmpdir(), 'fai-pdf-'));
    const pdfName = id + '.pdf';
    const pdf = path.join(temp, pdfName);
    await fs.writeFile(pdf, buffer);
    const { stdout } = await runProcess('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(process.cwd(), 'scripts', 'pdf_to_png.ps1'),
      '-PdfPath', pdf, '-OutPrefix', path.join(temp, id),
    ], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
    const encoded = stdout.split(/\r?\n/).find((line) => line.startsWith('JSON_RESULT:'));
    const parsed = encoded ? JSON.parse(encoded.slice('JSON_RESULT:'.length)) : [];
    const outputs: string[] = (Array.isArray(parsed) ? parsed : [parsed]).map((entry: string) => path.basename(entry));
    if (!outputs.length || outputs.some((entry, index) => entry !== id + '_page' + (index + 1) + '.png')) {
      throw new Error('Unexpected PDF conversion output.');
    }
    for (const name of [...outputs, pdfName]) {
      const destination = path.join(drawingsDir, name);
      await fs.copyFile(path.join(temp, name), destination);
      written.push(destination);
    }
    const pages = outputs.map(drawingUrl);
    return { pdfUrl: drawingUrl(pdfName), pages, drawingUrl: pages[0] };
  } catch (error) {
    await Promise.allSettled(written.map((file) => fs.unlink(file)));
    console.error('PDF conversion failed:', error);
    throw new DrawingError('PDF 轉換失敗，請確認圖面未加密且不超過 40 頁，或改上傳 PNG／JPG。', 422);
  } finally {
    convertingPdf = false;
    if (temp) await fs.rm(temp, { recursive: true, force: true }).catch(console.error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const { fileName, dataBase64 } = await readUpload(request);
    const ext = path.extname(fileName).toLowerCase();
    const raw = dataBase64.replace(/^data:[^;,]+;base64,/, '');
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length > maxDrawingBytes) throw new DrawingError('圖面檔案不可超過 20 MB。', 413);
    if (!isValidDrawing(buffer, ext)) throw new DrawingError('請上傳有效的 PDF、PNG 或 JPG 圖面。', 415);
    await fs.mkdir(drawingsDir, { recursive: true });
    const id = randomUUID();
    if (ext === '.pdf') return NextResponse.json({ ok: true, ...await convertPdf(id, buffer) });
    const name = id + ext;
    await fs.writeFile(path.join(drawingsDir, name), buffer);
    return NextResponse.json({ ok: true, pages: [drawingUrl(name)], drawingUrl: drawingUrl(name) });
  } catch (error) {
    if (error instanceof DrawingError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Drawing upload failed:', error);
    return NextResponse.json({ error: '圖面處理失敗，請稍後重試。' }, { status: 500 });
  }
}