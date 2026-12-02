import { randomUUID } from 'node:crypto';
import { cp, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Prisma } from '@prisma/client';
import { ensureSqlitePragmas, prisma } from '@/lib/prisma';
import { makeReportSnapshot, readReportMeasurements } from '@/lib/reportRecords';
import type { FaiDatabase, FaiHistoryEntry, MeasurementReport, ReportSnapshot, ReportSummary } from '@/types/fai';

type ReportSummaryRow = Omit<ReportSummary, 'standardMissing'> & { standardMissing: number | bigint };
type ReportRow = ReportSummaryRow & { version: number; snapshot: string; measurements: string };
type ReadLegacyDatabase = (client: Prisma.TransactionClient, preserveLegacy: boolean) => Promise<FaiDatabase>;
const migrationState = globalThis as typeof globalThis & { faiReportStorageReady?: Promise<void> };

export async function insertReport(client: Prisma.TransactionClient, report: MeasurementReport): Promise<void> {
  await client.$executeRaw`
    INSERT INTO FaiReport (id, partId, revisionId, partName, revisionCode, name, kind, status, createdAt, version, snapshot, measurements)
    VALUES (${report.id}, ${report.partId}, ${report.revisionId}, ${report.partName}, ${report.revisionCode},
      ${report.name}, ${report.kind}, ${report.status}, ${report.createdAt}, ${report.version}, ${JSON.stringify(report.snapshot)},
      ${JSON.stringify(report.measurements)})`;
}

export async function readReport(id: string): Promise<MeasurementReport | null> {
  const [row] = await prisma.$queryRaw<ReportRow[]>`
    SELECT f.*, NOT EXISTS (
      SELECT 1 FROM Revision r WHERE r.id = f.revisionId AND r.partId = f.partId
    ) AS standardMissing FROM FaiReport f WHERE f.id = ${id}`;
  if (!row) return null;
  return { ...row, standardMissing: Boolean(row.standardMissing), snapshot: JSON.parse(row.snapshot), measurements: JSON.parse(row.measurements) };
}

export async function readReportSummaries(query = ''): Promise<ReportSummary[]> {
  const needle = query.trim().toLowerCase();
  const rows = await prisma.$queryRaw<ReportSummaryRow[]>`
    SELECT f.id, f.partId, f.revisionId, f.partName, f.revisionCode, f.name, f.kind, f.status, f.createdAt,
      NOT EXISTS (SELECT 1 FROM Revision r WHERE r.id = f.revisionId AND r.partId = f.partId) AS standardMissing
    FROM FaiReport f WHERE ${needle} = ''
      OR instr(lower(f.partName), ${needle}) > 0 OR instr(lower(f.name), ${needle}) > 0
      OR instr(lower(f.revisionCode), ${needle}) > 0
      OR instr(lower(COALESCE(json_extract(f.snapshot, '$.part.drawingNo'), '')), ${needle}) > 0
      OR instr(lower(COALESCE(json_extract(f.snapshot, '$.part.partNo'), '')), ${needle}) > 0
      OR EXISTS (SELECT 1 FROM json_each(f.measurements, '$.batches') batch
        WHERE instr(lower(COALESCE(json_extract(batch.value, '$.batchNo'), '')), ${needle}) > 0)
    ORDER BY f.createdAt DESC, f.id ASC`;
  return rows.map((row) => ({ ...row, standardMissing: Boolean(row.standardMissing) }));
}

async function backupLegacyDatabase(): Promise<string> {
  const folder = path.join('backups', `before-report-separation-${new Date().toISOString().slice(0, 10)}-${randomUUID()}`);
  await mkdir(folder, { recursive: true });
  const dbFile = path.resolve(folder, 'dev.db');
  await prisma.$executeRaw`VACUUM INTO ${dbFile}`;
  const drawings = path.resolve('drawings');
  const drawingsExist = await stat(drawings).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  if (drawingsExist) await cp(drawings, path.join(folder, 'drawings'), { recursive: true, errorOnExist: true });
  return folder;
}

async function ensureSchemaObjects(): Promise<void> {
  await ensureSqlitePragmas();
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS FaiStandardVersion (id INTEGER NOT NULL PRIMARY KEY, version INTEGER NOT NULL)`;
  await prisma.$executeRaw`INSERT OR IGNORE INTO FaiStandardVersion (id, version) VALUES (1, 1)`;
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS FaiReport (
    id TEXT NOT NULL PRIMARY KEY, partId TEXT NOT NULL, revisionId TEXT NOT NULL, partName TEXT NOT NULL,
    revisionCode TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, createdAt TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1, snapshot TEXT NOT NULL, measurements TEXT NOT NULL
  )`;
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS FaiReportMigration (id INTEGER NOT NULL PRIMARY KEY, backup TEXT NOT NULL)`;
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS PartHistory (
    partId TEXT NOT NULL PRIMARY KEY,
    historyJson TEXT NOT NULL DEFAULT '[]',
    deletedIdsJson TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    updatedAt TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (partId) REFERENCES Part(id) ON DELETE CASCADE
  )`;
  const columns = await prisma.$queryRaw<{ name: string }[]>`PRAGMA table_info(FaiReport)`;
  if (!columns.some((column) => column.name === 'status')) {
    await prisma.$executeRaw`ALTER TABLE FaiReport ADD COLUMN status TEXT NOT NULL DEFAULT 'archived'`;
  }
  await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "idx_FaiReport_part_created" ON "FaiReport"("partId", "createdAt")`;
  await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "idx_FaiReport_revision_status" ON "FaiReport"("revisionId", "status")`;
  await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "idx_FaiReport_status_created" ON "FaiReport"("status", "createdAt")`;
}

export interface SharedPartHistory {
  history: FaiHistoryEntry[];
  historyDeletedIds: string[];
  historyNotes: string;
}

export async function readPartHistory(
  client: Prisma.TransactionClient,
  partId: string
): Promise<SharedPartHistory | null> {
  const [row] = await client.$queryRaw<{ historyJson: string; deletedIdsJson: string; notes: string }[]>`
    SELECT historyJson, deletedIdsJson, notes FROM PartHistory WHERE partId = ${partId}`;
  if (!row) return null;
  return {
    history: JSON.parse(row.historyJson) as FaiHistoryEntry[],
    historyDeletedIds: JSON.parse(row.deletedIdsJson) as string[],
    historyNotes: row.notes,
  };
}

export async function writePartHistory(
  client: Prisma.TransactionClient,
  partId: string,
  input: { history: FaiHistoryEntry[]; deletedIds: string[]; notes: string }
): Promise<void> {
  const historyJson = JSON.stringify(input.history);
  const deletedIdsJson = JSON.stringify(input.deletedIds);
  const updatedAt = new Date().toISOString();
  await client.$executeRaw`
    INSERT INTO PartHistory (partId, historyJson, deletedIdsJson, notes, updatedAt)
    VALUES (${partId}, ${historyJson}, ${deletedIdsJson}, ${input.notes}, ${updatedAt})
    ON CONFLICT(partId) DO UPDATE SET
      historyJson = excluded.historyJson,
      deletedIdsJson = excluded.deletedIdsJson,
      notes = excluded.notes,
      updatedAt = excluded.updatedAt`;
}

export function applyPartHistory(
  snapshot: ReportSnapshot,
  shared: SharedPartHistory
): ReportSnapshot {
  return {
    ...snapshot,
    history: shared.history,
    historyDeletedIds: shared.historyDeletedIds,
    historyNotes: shared.historyNotes,
  };
}

async function ensurePartHistoryBackfill(): Promise<void> {
  const existing = await prisma.$queryRaw<{ id: number }[]>`SELECT id FROM FaiReportMigration WHERE id = 2`;
  if (existing.length) return;
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.$executeRaw`INSERT OR IGNORE INTO FaiReportMigration (id, backup) VALUES (2, '')`;
    if (!claimed) return;
    const rows = await tx.$queryRaw<{ partId: string; snapshot: string }[]>`
      SELECT f.partId, f.snapshot
      FROM FaiReport f
      WHERE EXISTS (SELECT 1 FROM Part p WHERE p.id = f.partId)
      ORDER BY f.createdAt DESC, f.id ASC`;
    const seededParts = new Set<string>();
    for (const row of rows) {
      if (seededParts.has(row.partId)) continue;
      let snapshot: ReportSnapshot;
      try {
        snapshot = JSON.parse(row.snapshot) as ReportSnapshot;
      } catch {
        continue;
      }
      if (snapshot.history === undefined && snapshot.historyDeletedIds === undefined && snapshot.historyNotes === undefined) {
        continue;
      }
      seededParts.add(row.partId);
      await writePartHistory(tx, row.partId, {
        history: snapshot.history ?? [],
        deletedIds: snapshot.historyDeletedIds ?? [],
        notes: snapshot.historyNotes ?? '',
      });
    }
  }, { timeout: 120_000 });
}

async function migrateReports(readLegacy: ReadLegacyDatabase): Promise<void> {
  await ensureSchemaObjects();
  const existing = await prisma.$queryRaw<{ id: number }[]>`SELECT id FROM FaiReportMigration WHERE id = 1`;
  // 使用者已同意移除獨立多樣品報告流程及其舊資料。
  if (existing.length) {
    await prisma.$executeRaw`DROP TABLE IF EXISTS FaiGridReport`;
    await ensurePartHistoryBackfill();
    return;
  }
  const backup = await prisma.revision.count() > 0 ? await backupLegacyDatabase() : '';
  await prisma.$executeRaw`DROP TABLE IF EXISTS FaiGridReport`;

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.$executeRaw`INSERT OR IGNORE INTO FaiReportMigration (id, backup) VALUES (1, ${backup})`;
    if (!claimed) return;
    const previous = await readLegacy(tx, true);
    for (const part of previous.parts) {
      for (const revision of part.revisions) {
        await insertReport(tx, {
          id: `legacy:${revision.id}`,
          partId: part.id,
          revisionId: revision.id,
          partName: part.partName,
          revisionCode: revision.revCode,
          name: '既有報告',
          kind: 'legacy',
          status: 'archived',
          createdAt: new Date().toISOString(),
          version: 1,
          snapshot: makeReportSnapshot(part, revision, previous.settings),
          measurements: readReportMeasurements(revision),
        });
        await tx.revision.update({
          where: { id: revision.id },
          data: {
            batchesJson: JSON.stringify({
              batches: [],
              enabledToolCodes: revision.enabledToolCodes,
              balloonScale: revision.balloonScale,
              standardCompleted: true,
            }),
          },
        });
      }
    }
    await tx.dimensionItem.updateMany({ data: { samplesJson: '[]' } });
  }, { timeout: 120_000 });
  await ensurePartHistoryBackfill();
}

export async function ensureReportStorage(readLegacy: ReadLegacyDatabase): Promise<void> {
  await ensureSqlitePragmas();
  migrationState.faiReportStorageReady ??= migrateReports(readLegacy).catch((error: unknown) => {
    migrationState.faiReportStorageReady = undefined;
    throw error;
  });
  await migrationState.faiReportStorageReady;
}
