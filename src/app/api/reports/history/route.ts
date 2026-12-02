import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeparatedDatabase } from '@/lib/dbService';
import { applyPartHistory, readPartHistory, readReport, writePartHistory } from '@/lib/reportStorage';
import type { FaiHistoryEntry } from '@/types/fai';

export const dynamic = 'force-dynamic';

class HistoryConflictError extends Error {}

export async function PATCH(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json() as { id?: string; version?: number; history?: FaiHistoryEntry[]; notes?: string; deletedIds?: string[] };
    if (typeof body.id !== 'string' || !Number.isSafeInteger(body.version) || !Array.isArray(body.history)
      || typeof body.notes !== 'string' || body.notes.length > 5000 || body.history.length > 100
      || (body.deletedIds !== undefined && (!Array.isArray(body.deletedIds) || body.deletedIds.length > 500
        || !body.deletedIds.every((id) => typeof id === 'string' && id.length <= 120)))) {
      return NextResponse.json({ error: '履歷資料格式錯誤。' }, { status: 400 });
    }
    const reportId = body.id;
    const reportVersion = body.version as number;
    const history = body.history;
    const notes = body.notes;
    const requestedDeletedIds = body.deletedIds;
    const valid = history.every((row) => row && typeof row.id === 'string'
      && ['faiNo', 'date', 'content', 'fileName', 'projectNo', 'inspector', 'confirmer', 'sampleSign']
        .every((key) => typeof row[key as keyof FaiHistoryEntry] === 'string'));
    if (!valid) return NextResponse.json({ error: '履歷欄位格式錯誤。' }, { status: 400 });
    await ensureSeparatedDatabase();
    const report = await readReport(reportId);
    if (!report) return NextResponse.json({ error: '找不到此報告。' }, { status: 404 });
    if (report.status !== 'draft' || report.standardMissing) return NextResponse.json({ error: '此報告目前僅供查看，無法編輯履歷。' }, { status: 409 });
    const updated = await prisma.$transaction(async (tx) => {
      const existingShared = await readPartHistory(tx, report.partId);
      const related = await tx.$queryRaw<{ id: string; version: number; snapshot: string }[]>`
        SELECT id, version, snapshot FROM FaiReport WHERE partId = ${report.partId} AND status = 'draft'`;
      const active = related.find((item) => item.id === reportId);
      if (!active || active.version !== reportVersion) return null;
      const activeCurrentSnapshot = JSON.parse(active.snapshot) as typeof report.snapshot;
      const resolvedDeletedIds = requestedDeletedIds ?? existingShared?.historyDeletedIds ?? activeCurrentSnapshot.historyDeletedIds ?? [];
      await writePartHistory(tx, report.partId, {
        history,
        deletedIds: resolvedDeletedIds,
        notes,
      });
      const shared = {
        history,
        historyDeletedIds: resolvedDeletedIds,
        historyNotes: notes,
      };
      let activeSnapshot: typeof report.snapshot | undefined;
      for (const item of related) {
        const currentSnapshot = JSON.parse(item.snapshot) as typeof report.snapshot;
        const nextSnapshot = applyPartHistory(currentSnapshot, shared);
        const changed = await tx.$executeRaw`UPDATE FaiReport SET snapshot = ${JSON.stringify(nextSnapshot)}, version = version + 1
          WHERE id = ${item.id} AND version = ${item.version} AND status = 'draft'`;
        if (!changed) throw new HistoryConflictError();
        if (item.id === reportId) activeSnapshot = nextSnapshot;
      }
      return activeSnapshot ? { snapshot: activeSnapshot, version: active.version + 1 } : null;
    });
    if (!updated) return NextResponse.json({ error: '報告已更新，請重新載入後再儲存履歷。' }, { status: 409 });
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof HistoryConflictError) return NextResponse.json({ error: '品名履歷剛被其他人更新，請重新載入後再儲存。' }, { status: 409 });
    console.error('FAI report history update failed:', error);
    return NextResponse.json({ error: '履歷儲存失敗，請稍後重試。' }, { status: 500 });
  }
}
