import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { BATCH_COLUMNS, findLastFilledSample, normalizeSampleCount } from '@/lib/batchSamples';
import { ensureSeparatedDatabase, readDrawingDatabase } from '@/lib/dbService';
import { prisma } from '@/lib/prisma';
import { emptyMeasurements, getReportRevision, makeReportSnapshot, moldsForRevision } from '@/lib/reportRecords';
import { applyMeasurementsDelta, type ReportMeasurementsDelta } from '@/lib/reportDelta';
import { insertReport, readPartHistory, readReport, readReportSummaries } from '@/lib/reportStorage';
import type { MeasurementReport, ReportMeasurements } from '@/types/fai';

export const dynamic = 'force-dynamic';

function failure(error: unknown): NextResponse {
  console.error('FAI report request failed:', error);
  return NextResponse.json({ error: '報告資料處理失敗，請稍後重試。' }, { status: 500 });
}

export async function GET(request: Request): Promise<NextResponse> {
  try {
    await ensureSeparatedDatabase();
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json(await readReportSummaries(new URL(request.url).searchParams.get('q')?.slice(0, 200)));
    const report = await readReport(id);
    if (!report) return NextResponse.json({ error: '找不到此報告。' }, { status: 404 });
    return NextResponse.json(report);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json() as { partId?: string; revisionId?: string; name?: string };
    if (typeof body?.partId !== 'string' || typeof body.revisionId !== 'string' || typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100) {
      return NextResponse.json({ error: '請輸入報告名稱並選擇圖面版次。' }, { status: 400 });
    }
    await ensureSeparatedDatabase();
    const name = body.name.trim();
    return await prisma.$transaction(async (tx) => {
    const db = await readDrawingDatabase(tx, false);
    const part = db.parts.find((entry) => entry.id === body.partId);
    const revision = part?.revisions.find((entry) => entry.id === body.revisionId);
    if (!part || !revision) return NextResponse.json({ error: '找不到此圖面版次。' }, { status: 404 });
    if (!revision.standardCompleted) return NextResponse.json({ error: '請先到「圖面檢驗標準」完成標準設定。' }, { status: 409 });
    const sharedHistory = await readPartHistory(tx, part.id);
    const [latestPartReport] = await tx.$queryRaw<{ snapshot: string }[]>`
      SELECT snapshot FROM FaiReport WHERE partId = ${part.id} ORDER BY createdAt DESC LIMIT 1`;
    const latestPartSnapshot = latestPartReport ? JSON.parse(latestPartReport.snapshot) as MeasurementReport['snapshot'] : undefined;
    const snapshot = makeReportSnapshot(part, revision, db.settings);
    if (sharedHistory) {
      snapshot.history = sharedHistory.history;
      snapshot.historyDeletedIds = sharedHistory.historyDeletedIds;
      snapshot.historyNotes = sharedHistory.historyNotes;
    } else if (latestPartSnapshot?.history !== undefined || latestPartSnapshot?.historyDeletedIds !== undefined || latestPartSnapshot?.historyNotes !== undefined) {
      snapshot.history = latestPartSnapshot.history;
      snapshot.historyDeletedIds = latestPartSnapshot.historyDeletedIds;
      snapshot.historyNotes = latestPartSnapshot.historyNotes;
    }
    if (latestPartSnapshot) {
      snapshot.moldNo ||= latestPartSnapshot.moldNo;
      snapshot.moldCave ||= latestPartSnapshot.moldCave;
    }
    const report: MeasurementReport = {
      id: randomUUID(),
      partId: part.id,
      revisionId: revision.id,
      partName: part.partName,
      revisionCode: revision.revCode,
      name,
      kind: 'report',
      status: 'draft',
      createdAt: new Date().toISOString(),
      version: 1,
      snapshot,
      measurements: emptyMeasurements(undefined, moldsForRevision(revision)[0]?.id),
    };
    await insertReport(tx, report);
    return NextResponse.json(report, { status: 201 });
    }, { timeout: 120_000 });
  } catch (error) {
    return failure(error);
  }
}

function validBatch(batch: ReportMeasurements['batches'][number] | undefined): boolean {
  return Boolean(
    batch &&
      typeof batch.batchNo === 'string' &&
      typeof batch.date === 'string' &&
      (batch.moldId === undefined || (typeof batch.moldId === 'string' && batch.moldId.length <= 200)) &&
      (batch.sampleCount === undefined || normalizeSampleCount(batch.sampleCount) !== undefined)
  );
}

function validMeasurements(data: ReportMeasurements | undefined): data is ReportMeasurements {
  if (!data || !Array.isArray(data.batches) || !data.toolCodesByBatch || !data.samplesByItem) return false;
  const isTextArray = (values: unknown): boolean => Array.isArray(values) && values.every((value) => typeof value === 'string');
  return data.batches.every(validBatch)
    && Object.values(data.toolCodesByBatch).every(isTextArray)
    && Object.values(data.samplesByItem).every(isTextArray);
}

function validMeasurementsDelta(delta: ReportMeasurementsDelta | undefined): delta is ReportMeasurementsDelta {
  if (!delta || typeof delta !== 'object') return false;
  const isTextArray = (values: unknown): boolean => Array.isArray(values) && values.every((value) => typeof value === 'string');
  if (delta.moldCave !== undefined && typeof delta.moldCave !== 'string') return false;
  if (
    delta.batches !== undefined &&
    (!Array.isArray(delta.batches) ||
      !delta.batches.every((entry) => entry && Number.isSafeInteger(entry.index) && entry.index >= 0 && entry.index < BATCH_COLUMNS.length && validBatch(entry.batch)))
  ) {
    return false;
  }
  if (delta.toolCodesByBatch !== undefined && (!delta.toolCodesByBatch || !Object.values(delta.toolCodesByBatch).every(isTextArray))) {
    return false;
  }
  if (delta.samplesByItem !== undefined && (!delta.samplesByItem || !Object.values(delta.samplesByItem).every(isTextArray))) {
    return false;
  }
  return true;
}

export async function DELETE(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json() as { id?: string; version?: number; ids?: string[] };
    if (Array.isArray(body?.ids)) {
      const ids = [...new Set(body.ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim()))];
      if (!ids.length || ids.length !== body.ids.length || ids.length > 500) {
        return NextResponse.json({ error: '請選擇有效的報告（最多 500 筆）。' }, { status: 400 });
      }
      await ensureSeparatedDatabase();
      return await prisma.$transaction(async (tx) => {
        const placeholders = Prisma.join(ids);
        const removed = await tx.$executeRaw`DELETE FROM FaiReport WHERE id IN (${placeholders})`;
        if (removed !== ids.length) throw new Error('部分報告已被刪除或更新，請重新搜尋後再操作。');
        return NextResponse.json({ ok: true, deleted: removed });
      });
    }
    if (typeof body?.id !== 'string' || !body.id.trim()
        || !Number.isSafeInteger(body.version) || body.version! < 1) {
      return NextResponse.json({ error: '請選擇要刪除的報告。' }, { status: 400 });
    }
    await ensureSeparatedDatabase();
    const deleted = await prisma.$executeRaw`
      DELETE FROM FaiReport WHERE id = ${body.id} AND version = ${body.version}`;
    if (!deleted) {
      return NextResponse.json({ error: '報告已更新或已刪除，請重新整理清單後再確認。' }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json() as {
      id?: string;
      version?: number;
      measurements?: ReportMeasurements;
      delta?: ReportMeasurementsDelta;
    };
    const hasMeasurements = validMeasurements(body.measurements);
    const hasDelta = !hasMeasurements && validMeasurementsDelta(body.delta);
    if (typeof body?.id !== 'string' || typeof body.version !== 'number' || !Number.isSafeInteger(body.version)
        || body.version < 1 || (!hasMeasurements && !hasDelta)) {
      return NextResponse.json({ error: '量測資料格式錯誤。' }, { status: 400 });
    }
    await ensureSeparatedDatabase();
    const current = await readReport(body.id);
    if (!current) {
      return NextResponse.json({ error: '找不到此報告或已被刪除。' }, { status: 404 });
    }
    if (current.standardMissing) {
      return NextResponse.json({ error: '原圖面版次已移除，這份報告僅供查看及匯出。' }, { status: 409 });
    }
    if (current.status !== 'draft') {
      return NextResponse.json({ error: current.status === 'completed' ? '此報告已完成，量測資料已固定保存。' : '請先選擇「繼續填寫」。' }, { status: 409 });
    }
    const measurements: ReportMeasurements = hasMeasurements
      ? {
          ...body.measurements!,
          samplesByItem: { ...current.measurements.samplesByItem, ...body.measurements!.samplesByItem },
        }
      : applyMeasurementsDelta(current.measurements, body.delta!);
    const revision = getReportRevision({ ...current, measurements });
    for (const column of BATCH_COLUMNS) {
      const count = measurements.batches[column]?.sampleCount;
      const previous = current.measurements.batches[column]?.sampleCount;
      const last = findLastFilledSample(revision.items, column);
      if (previous !== undefined && count !== undefined && count < previous && count < last) {
        return NextResponse.json({ error: `第 ${column + 1} 批的第 ${last} 件已有量測值，請先清除後再減少樣品數。` }, { status: 422 });
      }
    }
    const changed = await prisma.$executeRaw`
      UPDATE FaiReport SET measurements = ${JSON.stringify(measurements)}, version = version + 1
      WHERE id = ${body.id} AND version = ${body.version} AND status = 'draft'
        AND EXISTS (SELECT 1 FROM Revision r WHERE r.id = FaiReport.revisionId AND r.partId = FaiReport.partId)`;
    if (!changed) {
      return NextResponse.json({ error: '報告已由其他頁面更新。本頁輸入仍在，請先保留內容再重新載入。' }, { status: 409 });
    }
    return NextResponse.json({ version: body.version + 1 });
  } catch (error) {
    return failure(error);
  }
}
