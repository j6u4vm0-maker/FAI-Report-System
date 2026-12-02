import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '@prisma/client';
import { reportInspectionTools } from '@/lib/reportLayout';
import { makeReportSnapshot } from '@/lib/reportRecords';
import type { FaiDatabase, ReportSnapshot } from '@/types/fai';

interface DraftSnapshotRow {
  id: string;
  snapshot: string;
}

export function standardContent(snapshot: ReportSnapshot) {
  const { syncState: _syncState, judgmentVersion: _judgmentVersion, history: _history, historyDeletedIds: _deleted, historyNotes: _notes,
    moldNo: _moldNo, moldCave: _moldCave, wordImport: _wordImport, ...standard } = snapshot;
  return { ...standard, tools: reportInspectionTools(snapshot.revision, snapshot.tools) };
}

export function updatedSnapshot(previous: ReportSnapshot, next: ReportSnapshot): ReportSnapshot {
  const oldItems = new Map(previous.revision.items.map((item) => [item.id, item]));
  const itemIds = new Set(next.revision.items.map((item) => item.id));
  const pending = new Set(previous.syncState?.pendingItemIds ?? []);
  const removed = new Map((previous.syncState?.removedItems ?? []).map((item) => [item.id, item]));
  for (const item of previous.revision.items) {
    if (!itemIds.has(item.id)) removed.set(item.id, item);
  }
  for (const item of next.revision.items) {
    const old = oldItems.get(item.id) ?? removed.get(item.id);
    removed.delete(item.id);
    const previousTool = previous.tools.find((tool) => tool.code === old?.tool);
    const nextTool = next.tools.find((tool) => tool.code === item.tool);
    if (!old || old.spec !== item.spec || old.tool !== item.tool
        || !isDeepStrictEqual(previous.preset, next.preset)
        || !isDeepStrictEqual(previousTool, nextTool)) {
      pending.add(item.id);
    }
  }
  return {
    ...next,
    ...(previous.history === undefined ? {} : { history: previous.history }),
    ...(previous.historyDeletedIds === undefined ? {} : { historyDeletedIds: previous.historyDeletedIds }),
    ...(previous.historyNotes === undefined ? {} : { historyNotes: previous.historyNotes }),
    ...(previous.moldNo === undefined ? {} : { moldNo: previous.moldNo }),
    ...(previous.moldCave === undefined ? {} : { moldCave: previous.moldCave }),
    ...(previous.wordImport === undefined ? {} : { wordImport: previous.wordImport }),
    syncState: {
      updatedAt: new Date().toISOString(),
      pendingItemIds: [...pending].filter((id) => itemIds.has(id)),
      removedItems: [...removed.values()],
    },
  };
}

// 與標準儲存共用交易。只替換標準快照，量測 JSON 保持原樣。
export async function syncDraftReports(client: Prisma.TransactionClient, db: FaiDatabase, before: FaiDatabase): Promise<void> {
  for (const part of db.parts) {
    for (const revision of part.revisions) {
      const next = JSON.parse(JSON.stringify(makeReportSnapshot(part, revision, db.settings))) as ReportSnapshot;
      const oldPart = before.parts.find((entry) => entry.id === part.id);
      const oldRevision = oldPart?.revisions.find((entry) => entry.id === revision.id);
      if (!revision.standardCompleted) {
        if (!oldPart || !oldRevision || (oldPart.partName === part.partName && oldPart.partNo === part.partNo
          && oldPart.drawingNo === part.drawingNo && oldRevision.revCode === revision.revCode && oldRevision.revDate === revision.revDate)) continue;
      } else if (oldPart && oldRevision?.standardCompleted) {
        const old = JSON.parse(JSON.stringify(makeReportSnapshot(oldPart, oldRevision, before.settings))) as ReportSnapshot;
        if (isDeepStrictEqual(standardContent(old), standardContent(next))) continue;
      }
      const reports = await client.$queryRaw<DraftSnapshotRow[]>`
        SELECT id, snapshot FROM FaiReport
        WHERE partId = ${part.id} AND revisionId = ${revision.id} AND status = 'draft'`;
      for (const report of reports) {
        const previous = JSON.parse(report.snapshot) as ReportSnapshot;
        const updated = revision.standardCompleted
          ? (isDeepStrictEqual(standardContent(previous), standardContent(next)) ? previous : updatedSnapshot(previous, next))
          : {
              ...previous,
              part: { ...previous.part, partName: part.partName, partNo: part.partNo, drawingNo: part.drawingNo },
              revision: { ...previous.revision, revCode: revision.revCode, revDate: revision.revDate },
            };
        if (isDeepStrictEqual(previous, updated)) continue;
        const snapshot = JSON.stringify(updated);
        await client.$executeRaw`
          UPDATE FaiReport SET snapshot = ${snapshot}, version = version + 1,
            partName = ${part.partName}, revisionCode = ${revision.revCode}
          WHERE id = ${report.id} AND status = 'draft'`;
      }
    }
  }
}
