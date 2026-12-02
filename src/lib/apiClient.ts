import type { FaiDatabase, Revision } from '@/types/fai';

export interface UploadDrawingResult {
  ok: boolean;
  pdfUrl?: string;
  pages?: string[];
  drawingUrl?: string;
  error?: string;
}

export interface LanUrlItem {
  interface: string;
  address: string;
  url: string;
}

async function safeParseResponseJson<T>(res: Response, fallback: T): Promise<T> {
  try {
    const text = await res.text();
    if (!text || !text.trim()) return fallback;
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export async function fetchDatabase(): Promise<FaiDatabase> {
  const res = await fetch('/api/db', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`讀取資料庫失敗 (${res.status})`);
  }
  const data = await safeParseResponseJson<FaiDatabase | null>(res, null);
  if (!data || !data.settings || !Array.isArray(data.parts)) {
    throw new Error('伺服器回傳的資料庫格式不完整，請重新載入');
  }
  const role = res.headers.get('x-fai-role');
  const rawRelease = res.headers.get('x-fai-release');
  let systemRelease: string | undefined;
  if (rawRelease) {
    try { systemRelease = decodeURIComponent(rawRelease); }
    catch { systemRelease = rawRelease; }
  }
  return { ...data, accessRole: role === 'operator' ? 'operator' : 'admin', ...(systemRelease ? { systemRelease } : {}) };
}

export class StandardSaveError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function persistDatabase(db: FaiDatabase, writeVersion: number): Promise<number> {
  const res = await fetch('/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...db, writeVersion }),
  });
  const body = await safeParseResponseJson<{ error?: string; ok?: boolean; writeVersion?: number }>(res, {});
  if (!res.ok) {
    throw new StandardSaveError(body.error || `儲存資料庫失敗 (${res.status})`, res.status);
  }
  if (body.ok !== true || typeof body.writeVersion !== 'number') throw new Error('伺服器未確認儲存，請重新載入最新版本。');
  return body.writeVersion;
}

export async function persistRevision(
  partId: string,
  revision: Revision,
  storageVersion: number | undefined,
  writeVersion: number
): Promise<number> {
  const res = await fetch('/api/revisions', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storageVersion, writeVersion, partId, revision }),
  });
  const body = await safeParseResponseJson<{ error?: string; ok?: boolean; writeVersion?: number }>(res, {});
  if (!res.ok) {
    throw new StandardSaveError(body.error || `儲存版次失敗 (${res.status})`, res.status);
  }
  if (body.ok !== true || typeof body.writeVersion !== 'number') throw new Error('伺服器未確認儲存，請重新載入最新版本。');
  return body.writeVersion;
}

export async function uploadDrawingFile(
  fileName: string,
  dataBase64: string
): Promise<UploadDrawingResult> {
  const res = await fetch('/api/upload-drawing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, dataBase64 }),
  });
  const data = await safeParseResponseJson<UploadDrawingResult>(res, { ok: false });
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `上傳失敗 (${res.status})`);
  }
  return data;
}

export async function fetchLanEndpoints(): Promise<LanUrlItem[]> {
  const res = await fetch('/api/lan', { cache: 'no-store' });
  if (!res.ok) throw new Error('無法取得內網網址');
  const data = await safeParseResponseJson<{ urls?: LanUrlItem[] }>(res, {});
  return data.urls || [];
}

export async function downloadExportReport(
  format: 'xlsx' | 'docx',
  payload: Record<string, unknown>,
  fallbackName: string
): Promise<void> {
  const startedAt = performance.now();
  const res = await fetch(`/api/export/${format}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errBody = await safeParseResponseJson<{ error?: string }>(res, {});
    throw new Error(errBody.error || `匯出 ${format.toUpperCase()} 失敗`);
  }
  const responseAt = performance.now();
  const blob = await res.blob();
  const downloadedAt = performance.now();
  console.info('[FAI export timing] Download', {
    format,
    requestMs: Math.round(responseAt - startedAt),
    blobReadMs: Math.round(downloadedAt - responseAt),
    totalMs: Math.round(downloadedAt - startedAt),
    bytes: blob.size,
    serverTiming: res.headers.get('Server-Timing'),
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${fallbackName}.${format}`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadPdfDrawingReport(
  payload: { part: unknown; rev: unknown; reportKey?: string; pages: Array<{ blob: Blob; width: number; height: number }> },
  fallbackName: string
): Promise<void> {
  const startedAt = performance.now();
  const formData = new FormData();
  formData.append('metadata', JSON.stringify({ part: payload.part, rev: payload.rev, reportKey: payload.reportKey }));
  payload.pages.forEach((page, index) => {
    formData.append(`page_${index}`, page.blob, `drawing_${index + 1}.jpg`);
    formData.append(`width_${index}`, String(page.width));
    formData.append(`height_${index}`, String(page.height));
  });

  const res = await fetch('/api/export/pdf', { method: 'POST', body: formData });
  if (!res.ok) {
    const errBody = await safeParseResponseJson<{ error?: string }>(res, {});
    throw new Error(errBody.error || '匯出 PDF 失敗');
  }
  const responseAt = performance.now();
  const blob = await res.blob();
  const downloadedAt = performance.now();
  console.info('[FAI export timing] Download', {
    format: 'pdf',
    requestMs: Math.round(responseAt - startedAt),
    blobReadMs: Math.round(downloadedAt - responseAt),
    totalMs: Math.round(downloadedAt - startedAt),
    bytes: blob.size,
    serverTiming: res.headers.get('Server-Timing'),
  });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${fallbackName}.pdf`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
