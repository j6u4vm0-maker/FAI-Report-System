import { NextResponse } from 'next/server';
import { getFullDatabase, saveFullDatabase, StandardConflictError, StandardInputError } from '@/lib/dbService';
import { getSystemReleaseInfo } from '@/lib/releaseInfo';
import { DRAWING_STORAGE_VERSION } from '@/lib/reportRecords';
import { enqueueStandardWrite } from '@/lib/standardWriteLock';
import type { FaiDatabase } from '@/types/fai';

export async function GET(): Promise<NextResponse> {
  try {
    const db = await getFullDatabase();
    return NextResponse.json(db, {
      status: 200,
      headers: { 'X-FAI-Release': encodeURIComponent(getSystemReleaseInfo().release) },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '讀取資料庫失敗';
    console.error('GET /api/db error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const rawText = await request.text();
    if (!rawText || !rawText.trim()) {
      return NextResponse.json({ error: '缺少標準資料' }, { status: 400 });
    }

    let payload: FaiDatabase;
    try {
      payload = JSON.parse(rawText) as FaiDatabase;
    } catch {
      return NextResponse.json({ error: '無效的標準資料' }, { status: 400 });
    }

    if (!payload || !payload.settings || !Array.isArray(payload.parts)) {
      return NextResponse.json({ error: '無效的資料庫格式' }, { status: 400 });
    }
    if (payload.storageVersion !== DRAWING_STORAGE_VERSION) {
      return NextResponse.json({ error: '這個頁面仍使用舊版資料格式，請重新整理再儲存。' }, { status: 409 });
    }

    const version = payload.writeVersion;
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
      return NextResponse.json({ error: '請重新載入頁面以取得最新標準版本。' }, { status: 409 });
    }
    const writeVersion = await enqueueStandardWrite(() => saveFullDatabase(payload, version));
    return NextResponse.json({ ok: true, writeVersion }, { status: 200 });
  } catch (err: unknown) {
    if (err instanceof StandardConflictError) return NextResponse.json({ error: err.message }, { status: 409 });
    if (err instanceof StandardInputError) return NextResponse.json({ error: err.message }, { status: 422 });
    const message = err instanceof Error ? err.message : '儲存資料庫失敗';
    console.error('POST /api/db error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
