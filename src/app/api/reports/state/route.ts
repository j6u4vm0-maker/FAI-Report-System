import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { ensureSeparatedDatabase, readDrawingDatabase } from '@/lib/dbService';
import { prisma } from '@/lib/prisma';
import { reportCompletionIssues } from '@/lib/reportCompletion';
import { makeReportSnapshot } from '@/lib/reportRecords';
import { standardContent, updatedSnapshot } from '@/lib/reportSync';
import type { MeasurementReport, ReportSnapshot, ReportSummary } from '@/types/fai';

export const dynamic = 'force-dynamic';
type StoredReport = ReportSummary & { version: number; snapshot: string; measurements: string };

async function findReport(tx: Prisma.TransactionClient, id: string): Promise<MeasurementReport | undefined> {
  const [row] = await tx.$queryRaw<StoredReport[]>`SELECT * FROM FaiReport WHERE id = ${id}`;
  return row ? { ...row, snapshot: JSON.parse(row.snapshot), measurements: JSON.parse(row.measurements) } : undefined;
}

async function resumeSnapshot(tx: Prisma.TransactionClient, report: MeasurementReport): Promise<ReportSnapshot | null> {
  const db = await readDrawingDatabase(tx, false);
  const part = db.parts.find((entry) => entry.id === report.partId);
  const revision = part?.revisions.find((entry) => entry.id === report.revisionId);
  if (!part || !revision?.standardCompleted) return null;
  return JSON.parse(JSON.stringify(makeReportSnapshot(part, revision, db.settings))) as ReportSnapshot;
}

function token(snapshot: ReportSnapshot): string {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

export async function GET(request: Request): Promise<NextResponse> {
  try {
    await ensureSeparatedDatabase();
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: '缺少報告。' }, { status: 400 });
    return await prisma.$transaction(async (tx) => {
      const report = await findReport(tx, id);
      if (!report) return NextResponse.json({ error: '找不到報告。' }, { status: 404 });
      if (report.status !== 'archived') return NextResponse.json({ error: '只有保留中的報告可繼續填寫。' }, { status: 409 });
      const snapshot = await resumeSnapshot(tx, report);
      if (!snapshot) return NextResponse.json({ error: '請先完成這份報告所屬版次的圖面標準。' }, { status: 409 });
      return NextResponse.json({ version: report.version, standardToken: token(snapshot), snapshot });
    });
  } catch (error) {
    console.error('Report resume preview failed:', error);
    return NextResponse.json({ error: '讀取標準差異失敗。' }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json() as { id?: string; version?: number; action?: string; itemIds?: string[]; standardToken?: string };
    if (typeof body?.id !== 'string' || !Number.isSafeInteger(body.version)
        || !['complete', 'resume', 'confirm', 'reopen'].includes(body.action ?? '')) {
      return NextResponse.json({ error: '無效的報告操作。' }, { status: 400 });
    }
    await ensureSeparatedDatabase();
    return await prisma.$transaction(async (tx) => {
      const report = await findReport(tx, body.id!);
      if (!report) return NextResponse.json({ error: '找不到報告。' }, { status: 404 });
      if (report.version !== body.version) return NextResponse.json({ error: '報告已更新，請重新查看後再操作。' }, { status: 409 });
      if (body.action !== 'reopen' && report.status === 'completed') {
        return NextResponse.json({ error: '已完成報告固定保存。如需修改請按「重新開啟編輯」。' }, { status: 409 });
      }
      const source = await tx.revision.findFirst({ where: { id: report.revisionId, partId: report.partId }, select: { id: true } });
      if (!source) return NextResponse.json({ error: '原圖面版次已移除，這份報告僅供查看及匯出。' }, { status: 409 });
      if (body.action === 'reopen') {
        if (report.status !== 'completed') return NextResponse.json({ error: '只有已完成的報告可重新開啟編輯。' }, { status: 409 });
        const next = await resumeSnapshot(tx, report);
        if (next) {
          if (!isDeepStrictEqual(standardContent(report.snapshot), standardContent(next))) {
            report.snapshot = updatedSnapshot(report.snapshot, next);
          }
          report.partName = next.part.partName;
          report.revisionCode = next.revision.revCode;
        }
        report.status = 'draft';
      } else if (body.action === 'resume') {
        if (report.status !== 'archived') return NextResponse.json({ error: '這份報告已可填寫。' }, { status: 409 });
        const next = await resumeSnapshot(tx, report);
        if (!next || token(next) !== body.standardToken) return NextResponse.json({ error: '標準已變動，請重新查看差異。' }, { status: 409 });
        report.snapshot = updatedSnapshot(report.snapshot, next);
        report.status = 'draft';
        report.partName = next.part.partName;
        report.revisionCode = next.revision.revCode;
      } else {
        if (report.status !== 'draft') return NextResponse.json({ error: '請先選擇「繼續填寫」。' }, { status: 409 });
        if (body.action === 'confirm') {
          if (!Array.isArray(body.itemIds) || !body.itemIds.length || !body.itemIds.every((id) => typeof id === 'string')) {
            return NextResponse.json({ error: '請選擇已確認的項目。' }, { status: 400 });
          }
          const sync = report.snapshot.syncState;
          if (sync) report.snapshot.syncState = { ...sync, pendingItemIds: sync.pendingItemIds.filter((id) => !body.itemIds!.includes(id)) };
        } else {
          const issues = reportCompletionIssues(report);
          if (issues.length) return NextResponse.json({ error: issues.join(' ') }, { status: 409 });
          report.snapshot.judgmentVersion = 2;
          report.status = 'completed';
        }
      }
      await tx.$executeRaw`
        UPDATE FaiReport SET status = ${report.status}, snapshot = ${JSON.stringify(report.snapshot)}, version = version + 1,
          partName = ${report.partName}, revisionCode = ${report.revisionCode}
        WHERE id = ${report.id} AND version = ${report.version}`;
      return NextResponse.json({ ...report, version: report.version + 1 });
    }, { timeout: 120_000 });
  } catch (error) {
    console.error('Report state update failed:', error);
    return NextResponse.json({ error: '報告狀態更新失敗，請重試。' }, { status: 500 });
  }
}
