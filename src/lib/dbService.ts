import type { Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { prisma } from '@/lib/prisma';
import { normalizeSampleCount } from '@/lib/batchSamples';
import { DRAWING_STORAGE_VERSION, invalidateChangedReportSettings, toolCatalogIssue } from '@/lib/reportRecords';
import { ensureReportStorage } from '@/lib/reportStorage';
import { syncDraftReports } from '@/lib/reportSync';
import { generalToleranceCatalogIssue } from '@/lib/generalToleranceCatalog';
import {
  ensureAppearanceFirstItem,
  standardItemIssues,
  STANDARD_INSPECTION_TOOLS,
} from '@/lib/reportLayout';
import type {
  BatchRecord,
  DimensionItem,
  EcSymbolConfig,
  FaiDatabase,
  GeneralTolerancePreset,
  Part,
  PreviousItemSnapshot,
  RevCircle,
  Revision,
  SystemSettings,
  ToolDefinition,
} from '@/types/fai';

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface StoredBatchesPayload {
  batches: BatchRecord[];
  toolCodesByBatch?: Record<string, string[]>;
  enabledToolCodes?: string[];
  balloonScale?: number;
  standardCompleted?: boolean;
  wordItemLabels?: Revision['wordItemLabels'];
  moldNo?: string;
  moldCave?: string;
  molds?: Revision['molds'];
}

export function parseBatchesField(raw: string | null | undefined): StoredBatchesPayload {
  const parsed = safeParseJson<BatchRecord[] | StoredBatchesPayload>(raw, []);
  if (Array.isArray(parsed)) return { batches: parsed };
  return {
    batches: Array.isArray(parsed.batches) ? parsed.batches : [],
    toolCodesByBatch: parsed.toolCodesByBatch,
    enabledToolCodes: Array.isArray(parsed.enabledToolCodes) ? parsed.enabledToolCodes : undefined,
    balloonScale: typeof parsed.balloonScale === 'number' ? parsed.balloonScale : undefined,
    standardCompleted: parsed.standardCompleted === true,
    wordItemLabels: parsed.wordItemLabels,
    moldNo: typeof parsed.moldNo === 'string' ? parsed.moldNo : undefined,
    moldCave: typeof parsed.moldCave === 'string' ? parsed.moldCave : undefined,
    molds: Array.isArray(parsed.molds) ? parsed.molds.filter((mold) => mold && typeof mold.id === 'string'
      && typeof mold.moldNo === 'string' && typeof mold.moldCave === 'string') : undefined,
  };
}

export function buildSettingsFromConfig(
  config: { defaultTool: string; autoPinGaugeForDia: boolean; toolsJson: string; generalTolerancePresetsJson: string } | null
): SystemSettings {
  const rawTools = safeParseJson<ToolDefinition[]>(config?.toolsJson, []);
  const isLegacyTools =
    rawTools.length === 0 ||
    rawTools.some((t) => t.name === '投影機 (Projection)' || t.name === '2.5D 光學影像量測儀');
  return {
    defaultTool: config?.defaultTool ?? 'C',
    autoPinGaugeForDia: config?.autoPinGaugeForDia ?? false,
    tools: isLegacyTools ? STANDARD_INSPECTION_TOOLS : rawTools,
    generalTolerancePresets: safeParseJson<GeneralTolerancePreset[]>(config?.generalTolerancePresetsJson, []),
  };
}

export function mapRevisionRecord(
  r: {
    id: string;
    revCode: string;
    ecnNo: string;
    revDate: string;
    designer: string;
    revNote: string;
    activeRevSymbol: string;
    generalTolPresetId: string;
    drawingUrl: string;
    drawingRotation: number;
    batchesJson: string;
    revCirclesJson: string;
    ecSymbolsJson: string;
    items: Array<{
      id: string;
      no: number;
      x: number;
      y: number;
      spec: string;
      tool: string;
      isKey: boolean;
      revSymbol: string;
      isChanged: boolean;
      samplesJson: string;
      ecNumsJson: string;
      prevDataJson: string | null;
    }>;
  },
  preserveLegacy: boolean
): Revision {
  const batchData = parseBatchesField(r.batchesJson);
  const items = r.items.map((it): DimensionItem => ({
    id: it.id.startsWith(`${r.id}_`) ? it.id.slice(r.id.length + 1) : it.id,
    no: it.no,
    x: it.x,
    y: it.y,
    spec: it.spec,
    tool: it.tool,
    isKey: it.isKey,
    revSymbol: it.revSymbol,
    isChanged: it.isChanged,
    samples: preserveLegacy ? safeParseJson<string[]>(it.samplesJson, []) : [],
    ecNums: safeParseJson<string[]>(it.ecNumsJson, []),
    prevData: safeParseJson<PreviousItemSnapshot | null>(it.prevDataJson, null),
  }));
  return {
    id: r.id,
    revCode: r.revCode,
    ecnNo: r.ecnNo,
    revDate: r.revDate,
    designer: r.designer,
    revNote: r.revNote,
    activeRevSymbol: r.activeRevSymbol,
    generalTolPresetId: r.generalTolPresetId,
    drawingUrl: r.drawingUrl,
    drawingRotation: r.drawingRotation,
    balloonScale: batchData.balloonScale,
    batches: preserveLegacy
      ? batchData.batches.map((b) => ({
          batchNo: b.batchNo || '',
          date: b.date ?? '',
          sampleCount: normalizeSampleCount(b.sampleCount),
          moldId: typeof b.moldId === 'string' ? b.moldId : undefined,
        }))
      : [],
    toolCodesByBatch: preserveLegacy ? batchData.toolCodesByBatch : undefined,
    enabledToolCodes: batchData.enabledToolCodes,
    standardCompleted: batchData.standardCompleted,
    wordItemLabels: batchData.wordItemLabels,
    moldNo: batchData.moldNo,
    moldCave: batchData.moldCave,
    molds: batchData.molds,
    revCircles: safeParseJson<RevCircle[]>(r.revCirclesJson, []),
    ecSymbols: safeParseJson<EcSymbolConfig[]>(r.ecSymbolsJson, []),
    items: preserveLegacy ? items : ensureAppearanceFirstItem(items).map((item) => ({ ...item, samples: [] })),
  };
}

export async function readDrawingDatabase(client: Prisma.TransactionClient, preserveLegacy: boolean): Promise<FaiDatabase> {
  const config = await client.systemConfig.findUnique({ where: { id: 'default' } });
  const settings = buildSettingsFromConfig(config);

  const dbParts = await client.part.findMany({
    orderBy: { sortOrder: 'asc' },
    include: {
      revisions: {
        orderBy: { sortOrder: 'asc' },
        include: {
          items: { orderBy: { no: 'asc' } },
        },
      },
    },
  });

  const parts: Part[] = dbParts.map((p) => ({
    id: p.id,
    partNo: p.partNo,
    partName: p.partName,
    drawingNo: p.drawingNo,
    activeRevisionId: p.activeRevisionId ?? p.revisions[0]?.id ?? '',
    revisions: p.revisions.map((r) => mapRevisionRecord(r, preserveLegacy)),
  }));

  return { storageVersion: DRAWING_STORAGE_VERSION, settings, parts };
}

export async function ensureSeparatedDatabase(): Promise<void> {
  await ensureReportStorage(readDrawingDatabase);
}

export async function getFullDatabase(): Promise<FaiDatabase> {
  await ensureSeparatedDatabase();
  return prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ version: number }[]>`SELECT version FROM FaiStandardVersion WHERE id = 1`;
    return { ...await readDrawingDatabase(tx, false), writeVersion: row.version };
  });
}

export class StandardConflictError extends Error {
  constructor() {
    super('圖面標準已由另一頁更新。本頁修改尚未儲存，請先保留內容並重新載入最新標準。');
  }
}

export class StandardInputError extends Error {}

export async function saveFullDatabase(payload: FaiDatabase, expectedVersion: number): Promise<number> {
  await ensureSeparatedDatabase();
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.$executeRaw`
      UPDATE FaiStandardVersion SET version = version + 1 WHERE id = 1 AND version = ${expectedVersion}`;
    if (!claimed) throw new StandardConflictError();
    const before = await readDrawingDatabase(tx, false);
    if (!isDeepStrictEqual(before.settings.generalTolerancePresets, payload.settings.generalTolerancePresets)) {
      const issue = generalToleranceCatalogIssue(before, payload);
      if (issue) throw new StandardInputError(issue);
    }
    const nextRevisions = new Map(payload.parts.map((part) => [part.id, new Set(part.revisions.map((rev) => rev.id))]));
    const removedRevisions = new Map(before.parts.map((part) => [
      part.id, new Set(part.revisions.filter((rev) => !nextRevisions.get(part.id)?.has(rev.id)).map((rev) => rev.id)),
    ]));
    if ([...removedRevisions.values()].some((ids) => ids.size)) {
      const drafts = await tx.$queryRaw<{ partId: string; revisionId: string }[]>`
        SELECT partId, revisionId FROM FaiReport WHERE status = 'draft'`;
      if (drafts.some((draft) => removedRevisions.get(draft.partId)?.has(draft.revisionId))) {
        throw new StandardInputError('此品名或版次仍有填寫中的報告，請先完成報告再移除。已保存的歷史報告會保留。');
      }
    }
    if (!isDeepStrictEqual(before.settings.tools, payload.settings.tools)) {
      const issue = toolCatalogIssue(before, payload);
      if (issue) throw new StandardInputError(issue);
      payload = invalidateChangedReportSettings(before, payload);
    }
    if (!isDeepStrictEqual(before.settings, payload.settings)) {
      const data = {
        defaultTool: payload.settings.defaultTool,
        autoPinGaugeForDia: payload.settings.autoPinGaugeForDia,
        toolsJson: JSON.stringify(payload.settings.tools),
        generalTolerancePresetsJson: JSON.stringify(payload.settings.generalTolerancePresets),
      };
      await tx.systemConfig.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
    }

    const oldParts = new Map(before.parts.map((part, index) => [part.id, { part, index }]));
    const removed = before.parts.filter((part) => !payload.parts.some((next) => next.id === part.id)).map((part) => part.id);
    if (removed.length) await tx.part.deleteMany({ where: { id: { in: removed } } });

    for (const [sortOrder, part] of payload.parts.entries()) {
      const old = oldParts.get(part.id);
      const { id, revisions: _revisions, ...label } = part;
      if (old?.index !== sortOrder || !isDeepStrictEqual(label, partLabel(old.part))) {
        const data = { ...label, activeRevisionId: label.activeRevisionId || null, sortOrder };
        await tx.part.upsert({ where: { id }, create: { id, ...data }, update: data });
      }

      const oldRevs = old?.part.revisions ?? [];
      const removedRevs = oldRevs.filter((rev) => !part.revisions.some((next) => next.id === rev.id)).map((rev) => rev.id);
      if (removedRevs.length) await tx.revision.deleteMany({ where: { partId: id, id: { in: removedRevs } } });
      for (const [index, rev] of part.revisions.entries()) {
        const oldIndex = oldRevs.findIndex((entry) => entry.id === rev.id);
        if (oldIndex === index && JSON.stringify(rev) === JSON.stringify(oldRevs[oldIndex])) continue;
        if (rev.standardCompleted && !oldRevs[oldIndex]?.standardCompleted) {
          const presets = payload.settings.generalTolerancePresets;
          const preset = presets.find((entry) => entry.id === rev.generalTolPresetId) ?? presets[0] ?? null;
          const issues = standardItemIssues(rev, preset, payload.settings.tools);
          if (issues.length) throw new StandardInputError(issues.slice(0, 3).join(' '));
        }
        const data = revisionData(rev, id, index);
        await tx.revision.upsert({ where: { id: rev.id }, create: { id: rev.id, ...data }, update: data });
        await saveRevisionItems(tx, rev);
      }
    }
    const saved = await readDrawingDatabase(tx, false);
    await syncDraftReports(tx, saved, before);
    return expectedVersion + 1;
  }, { timeout: 120_000 });
}

function partLabel({ revisions: _revisions, id: _id, ...label }: Part): Omit<Part, 'revisions' | 'id'> {
  return label;
}

export function revisionData(rev: Revision, partId: string, sortOrder: number) {
  return {
    partId, sortOrder, revCode: rev.revCode, ecnNo: rev.ecnNo || '', revDate: rev.revDate || '',
    designer: rev.designer || '', revNote: rev.revNote || '', activeRevSymbol: rev.activeRevSymbol || '',
    generalTolPresetId: rev.generalTolPresetId || 'gt_single_05', drawingUrl: rev.drawingUrl || '',
    drawingRotation: rev.drawingRotation ?? 0,
    batchesJson: JSON.stringify({
      batches: [], enabledToolCodes: rev.enabledToolCodes, balloonScale: rev.balloonScale,
      standardCompleted: rev.standardCompleted === true,
      wordItemLabels: rev.wordItemLabels,
      moldNo: rev.moldNo, moldCave: rev.moldCave,
      molds: rev.molds,
    }),
    revCirclesJson: JSON.stringify(rev.revCircles || []), ecSymbolsJson: JSON.stringify(rev.ecSymbols || []),
  };
}

export async function appendDrawingStandard(
  tx: Prisma.TransactionClient, part: Part, revision: Revision, isNewPart: boolean,
): Promise<void> {
  if (isNewPart) {
    const { revisions: _revisions, ...data } = part;
    const { _max } = await tx.part.aggregate({ _max: { sortOrder: true } });
    await tx.part.create({ data: { ...data, sortOrder: (_max.sortOrder ?? -1) + 1 } });
  }
  const { _max } = await tx.revision.aggregate({ where: { partId: part.id }, _max: { sortOrder: true } });
  await tx.revision.create({ data: { id: revision.id, ...revisionData(revision, part.id, (_max.sortOrder ?? -1) + 1) } });
  await saveRevisionItems(tx, revision);
  if (!isNewPart) await tx.part.update({ where: { id: part.id }, data: { activeRevisionId: revision.id } });
}

export async function saveRevisionItems(tx: Prisma.TransactionClient, rev: Revision): Promise<void> {
  const existing = await tx.dimensionItem.findMany({ where: { revisionId: rev.id } });
  const byId = new Map(existing.map((item) => [item.id, item]));
  const keep = new Set<string>();
  for (const item of rev.items) {
    const id = `${rev.id}_${item.id}`;
    keep.add(id);
    const data = {
      revisionId: rev.id, no: item.no, x: item.x, y: item.y, spec: item.spec, tool: item.tool,
      isKey: item.isKey, revSymbol: item.revSymbol, isChanged: item.isChanged, samplesJson: '[]',
      ecNumsJson: JSON.stringify(item.ecNums), prevDataJson: item.prevData ? JSON.stringify(item.prevData) : null,
    };
    if (!isDeepStrictEqual(byId.get(id), { id, ...data })) {
      await tx.dimensionItem.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
  }
  const removed = existing.filter((item) => !keep.has(item.id)).map((item) => item.id);
  if (removed.length) {
    await tx.dimensionItem.deleteMany({ where: { revisionId: rev.id, id: { in: removed } } });
  }
}
