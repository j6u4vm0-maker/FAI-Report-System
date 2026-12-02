import {
  buildSettingsFromConfig,
  ensureSeparatedDatabase,
  mapRevisionRecord,
  revisionData,
  saveRevisionItems,
  StandardConflictError,
  StandardInputError,
} from '@/lib/dbService';
import { prisma } from '@/lib/prisma';
import { DRAWING_STORAGE_VERSION } from '@/lib/reportRecords';
import { ensureAppearanceFirstItem, standardItemIssues } from '@/lib/reportLayout';
import { syncDraftReports } from '@/lib/reportSync';
import type { FaiDatabase, Part, Revision } from '@/types/fai';

/**
 * 單一版次局部更新交易：僅讀寫目標品名與版次，避免全庫重讀與序列化開銷。
 */
export async function saveSingleRevision(
  partId: string,
  revision: Revision,
  expectedVersion: number
): Promise<number> {
  await ensureSeparatedDatabase();
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.$executeRaw`
      UPDATE FaiStandardVersion SET version = version + 1 WHERE id = 1 AND version = ${expectedVersion}`;
    if (!claimed) throw new StandardConflictError();

    const partRow = await tx.part.findUnique({ where: { id: partId } });
    const revRow = await tx.revision.findFirst({
      where: { id: revision.id, partId },
      include: { items: { orderBy: { no: 'asc' } } },
    });
    if (!partRow || !revRow) throw new StandardConflictError();

    const config = await tx.systemConfig.findUnique({ where: { id: 'default' } });
    const settings = buildSettingsFromConfig(config);
    const oldRevision = mapRevisionRecord(revRow, false);

    const normalizedRevision: Revision = {
      ...revision,
      items: ensureAppearanceFirstItem(revision.items).map((item) => ({ ...item, samples: [] })),
    };

    if (normalizedRevision.standardCompleted && !oldRevision.standardCompleted) {
      const preset =
        settings.generalTolerancePresets.find((entry) => entry.id === normalizedRevision.generalTolPresetId) ??
        settings.generalTolerancePresets[0] ??
        null;
      const issues = standardItemIssues(normalizedRevision, preset, settings.tools);
      if (issues.length) throw new StandardInputError(issues.slice(0, 3).join(' '));
    }

    const data = revisionData(normalizedRevision, partId, revRow.sortOrder);
    await tx.revision.update({ where: { id: revision.id }, data });
    await saveRevisionItems(tx, normalizedRevision);

    const basePart: Omit<Part, 'revisions'> = {
      id: partRow.id,
      partNo: partRow.partNo,
      partName: partRow.partName,
      drawingNo: partRow.drawingNo,
      activeRevisionId: partRow.activeRevisionId ?? revRow.id,
    };
    const beforeDb: FaiDatabase = {
      storageVersion: DRAWING_STORAGE_VERSION,
      settings,
      parts: [{ ...basePart, revisions: [oldRevision] }],
    };
    const nextDb: FaiDatabase = {
      storageVersion: DRAWING_STORAGE_VERSION,
      settings,
      parts: [{ ...basePart, revisions: [normalizedRevision] }],
    };
    await syncDraftReports(tx, nextDb, beforeDb);
    return expectedVersion + 1;
  }, { timeout: 120_000 });
}
