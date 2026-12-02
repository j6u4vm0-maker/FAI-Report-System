import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { ensureSeparatedDatabase, readDrawingDatabase } from '@/lib/dbService';
import { prisma } from '@/lib/prisma';
import { insertReport, readPartHistory } from '@/lib/reportStorage';
import { makeReportSnapshot } from '@/lib/reportRecords';
import { updatedSnapshot } from '@/lib/reportSync';
import { copyReportMeasurements, reportCopyDifferences } from '@/lib/reportCopy';
import type { ReportCopyInput } from '@/lib/reportCopy';
import type { MeasurementReport } from '@/types/fai';

class CopyError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function copyContext(tx: Prisma.TransactionClient, sourceId: string) {
  const [row] = await tx.$queryRaw<(Omit<MeasurementReport, 'snapshot' | 'measurements'> & { snapshot: string; measurements: string })[]>`
    SELECT * FROM FaiReport WHERE id = ${sourceId}`;
  if (!row) throw new CopyError('原報告已刪除，請重新搜尋。', 404);
  const source: MeasurementReport = { ...row, snapshot: JSON.parse(row.snapshot), measurements: JSON.parse(row.measurements) };
  const db = await readDrawingDatabase(tx, false);
  const part = db.parts.find((entry) => entry.id === source.partId);
  const revision = part?.revisions.find((entry) => entry.id === source.revisionId);
  if (!part || !revision) throw new CopyError('原版次已移除，目前可查看及匯出原報告。請先恢復同版次標準，再建立新報告。', 409);
  if (!revision.standardCompleted) throw new CopyError('請先完成原報告同版次的圖面檢驗標準，再建立新報告。', 409);
  const snapshot = makeReportSnapshot(part, revision, db.settings);
  const token = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  return { source, snapshot, token };
}

function failure(error: unknown): NextResponse {
  if (error instanceof CopyError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error('Report copy failed:', error);
  return NextResponse.json({ error: '複製報告失敗，請稍後重試。' }, { status: 500 });
}

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const id = new URL(request.url).searchParams.get('sourceId');
    if (!id) return NextResponse.json({ error: '請選擇來源報告。' }, { status: 400 });
    await ensureSeparatedDatabase();
    return await prisma.$transaction(async (tx) => {
      const { source, snapshot, token } = await copyContext(tx, id);
      const { snapshot: _snapshot, measurements: _measurements, ...summary } = source;
      return NextResponse.json({ source: summary, standardToken: token, differences: reportCopyDifferences(source.snapshot, snapshot), batches: source.measurements.batches });
    });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json() as ReportCopyInput;
    if (typeof body?.sourceId !== 'string' || typeof body.name !== 'string' || !body.name.trim()
        || body.name.trim().length > 100 || !Number.isSafeInteger(body.sourceVersion)
        || typeof body.standardToken !== 'string' || !['blank', 'retain'].includes(body.mode)) {
      return NextResponse.json({ error: '請輸入報告名稱並選擇建立方式。' }, { status: 400 });
    }
    await ensureSeparatedDatabase();
    return await prisma.$transaction(async (tx) => {
      const { source, snapshot, token } = await copyContext(tx, body.sourceId);
      if (source.version !== body.sourceVersion || token !== body.standardToken) {
        throw new CopyError('原報告或標準已更新，請重新載入差異並確認後再建立。', 409);
      }
      const sharedHistory = await readPartHistory(tx, source.partId);
      const report: MeasurementReport = {
        id: randomUUID(), partId: source.partId, revisionId: source.revisionId,
        partName: snapshot.part.partName, revisionCode: snapshot.revision.revCode,
        name: body.name.trim(), kind: 'report', status: 'draft',
        createdAt: new Date().toISOString(), version: 1,
        snapshot: {
          ...(body.mode === 'retain' ? updatedSnapshot(source.snapshot, snapshot) : snapshot),
          history: sharedHistory ? sharedHistory.history : source.snapshot.history,
          historyDeletedIds: sharedHistory ? sharedHistory.historyDeletedIds : source.snapshot.historyDeletedIds,
          historyNotes: sharedHistory ? sharedHistory.historyNotes : source.snapshot.historyNotes,
          moldNo: source.snapshot.moldNo,
          moldCave: source.snapshot.moldCave,
        },
        measurements: copyReportMeasurements(source, body.mode),
      };
      await insertReport(tx, report);
      return NextResponse.json(report, { status: 201 });
    }, { timeout: 120_000 });
  } catch (error) { return failure(error); }
}
