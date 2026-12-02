import { NextResponse } from 'next/server';
import { StandardConflictError, StandardInputError } from '@/lib/dbService';
import { saveSingleRevision } from '@/lib/revisionService';
import { DRAWING_STORAGE_VERSION } from '@/lib/reportRecords';
import { enqueueStandardWrite } from '@/lib/standardWriteLock';
import type { Revision } from '@/types/fai';

interface RevisionPatchPayload {
  storageVersion?: number;
  writeVersion?: number;
  partId?: string;
  revision?: Revision;
}

export async function PATCH(request: Request): Promise<NextResponse> {
  try {
    const rawText = await request.text();
    if (!rawText || !rawText.trim()) {
      return NextResponse.json({ error: '缺少版次標準資料' }, { status: 400 });
    }
    let payload: RevisionPatchPayload;
    try {
      payload = JSON.parse(rawText) as RevisionPatchPayload;
    } catch {
      return NextResponse.json({ error: '無效的版次資料格式' }, { status: 400 });
    }
    if (payload.storageVersion !== DRAWING_STORAGE_VERSION) {
      return NextResponse.json({ error: '這個頁面仍使用舊版資料格式，請重新整理再儲存。' }, { status: 409 });
    }
    const version = payload.writeVersion;
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
      return NextResponse.json({ error: '請重新載入頁面以取得最新標準版本。' }, { status: 409 });
    }
    if (typeof payload.partId !== 'string' || !payload.partId || !payload.revision || typeof payload.revision.id !== 'string' || !Array.isArray(payload.revision.items)) {
      return NextResponse.json({ error: '版次識別或項目格式不完整' }, { status: 400 });
    }
    const writeVersion = await enqueueStandardWrite(() => saveSingleRevision(payload.partId!, payload.revision!, version));
    return NextResponse.json({ ok: true, writeVersion }, { status: 200 });
  } catch (err: unknown) {
    if (err instanceof StandardConflictError) return NextResponse.json({ error: err.message }, { status: 409 });
    if (err instanceof StandardInputError) return NextResponse.json({ error: err.message }, { status: 422 });
    const message = err instanceof Error ? err.message : '儲存版次資料失敗';
    console.error('PATCH /api/revisions error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
