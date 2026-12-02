import { BATCH_COLUMNS, normalizeSampleCount } from '@/lib/batchSamples';
import { inspectionToolCodes } from '@/lib/reportLayout';
import type {
  MeasurementReport,
  Part,
  ReportMeasurements,
  ReportSnapshot,
  Revision,
  MoldRecord,
  SystemSettings,
  FaiDatabase,
} from '@/types/fai';

export const DRAWING_STORAGE_VERSION = 3;

export function toolCatalogIssue(previous: FaiDatabase, next: FaiDatabase): string | undefined {
  const tools = next.settings.tools;
  const codes = new Set(tools.map((tool) => tool.code.trim().toUpperCase()));
  if (!tools.length || codes.has('')) return '請至少保留一個有效的量具代號。';
  if (codes.size !== tools.length) return '量具代號不可重複。';
  const exactCodes = new Set(tools.map((tool) => tool.code));
  if (!exactCodes.has('E')) return '請保留外觀檢查使用的 E（目視）量具。';
  const removedCodes = new Set(previous.settings.tools.filter((tool) => !exactCodes.has(tool.code)).map((tool) => tool.code));
  for (const part of next.parts) {
    for (const revision of part.revisions) {
      const removed = [...inspectionToolCodes(revision)].find((code) => removedCodes.has(code));
      if (removed) return `「${part.partName}／${revision.revCode}」仍引用量具 ${removed}。請先更換尺寸量具或取消勾選，再刪除或更改代號。`;
    }
  }
}

function standardSettings(snapshot: ReportSnapshot) {
  const codes = [...inspectionToolCodes(snapshot.revision)].sort();
  const chosen = [...new Set(snapshot.revision.enabledToolCodes ?? codes)].sort();
  return [snapshot.preset, chosen, codes.map((code) => snapshot.tools.find((tool) => tool.code === code) ?? null)];
}

export function invalidateChangedReportSettings(previous: FaiDatabase, next: FaiDatabase): FaiDatabase {
  return {
    ...next,
    parts: next.parts.map((part) => ({
      ...part,
      revisions: part.revisions.map((revision) => {
        const oldPart = previous.parts.find((entry) => entry.id === part.id);
        const old = oldPart?.revisions.find((entry) => entry.id === revision.id);
        if (!oldPart || !old) return revision;
        const before = makeReportSnapshot(oldPart, old, previous.settings);
        const after = makeReportSnapshot(part, revision, next.settings);
        return JSON.stringify(standardSettings(before)) === JSON.stringify(standardSettings(after))
          ? revision : { ...revision, standardCompleted: false };
      }),
    })),
  };
}

export function makeReportSnapshot(part: Part, revision: Revision, settings: SystemSettings): ReportSnapshot {
  const { revisions: _revisions, ...partLabel } = part;
  const { items, batches: _batches, toolCodesByBatch: _codes, ...standard } = revision;
  const preset = settings.generalTolerancePresets.find((p) => p.id === standard.generalTolPresetId)
    ?? settings.generalTolerancePresets[0] ?? null;
  return {
    part: partLabel,
    revision: { ...standard, items: items.map(({ samples: _samples, ...item }) => item) },
    preset,
    tools: settings.tools,
    moldNo: revision.moldNo,
    moldCave: revision.moldCave,
    molds: moldsForRevision(revision),
  };
}

export function moldsForRevision(revision: Pick<Revision, 'molds' | 'moldNo' | 'moldCave'>): MoldRecord[] {
  const saved = revision.molds?.filter((mold) => mold && typeof mold.id === 'string'
    && typeof mold.moldNo === 'string' && typeof mold.moldCave === 'string');
  if (saved?.length) return saved;
  if (revision.moldNo?.trim() || revision.moldCave?.trim()) {
    return [{ id: 'legacy-mold', moldNo: revision.moldNo ?? '', moldCave: revision.moldCave ?? '' }];
  }
  return [];
}

export function formatMoldList(molds: readonly MoldRecord[]): string {
  return molds.map((mold, index) => mold.moldNo.trim() || `模具 ${index + 1}`).join('；');
}

export function formatMoldCavities(molds: readonly MoldRecord[]): string {
  return molds.map((mold, index) => {
    const cave = mold.moldCave.trim();
    if (!cave) return '';
    const name = mold.moldNo.trim() || `模具 ${index + 1}`;
    return `${name}：${cave}穴`;
  }).filter(Boolean).join('；');
}

export function readReportMeasurements(revision: Revision, includeMoldCave = false): ReportMeasurements {
  return {
    ...(includeMoldCave && revision.moldCave !== undefined && { moldCave: revision.moldCave }),
    batches: revision.batches,
    toolCodesByBatch: revision.toolCodesByBatch ?? {},
    samplesByItem: Object.fromEntries(revision.items.map((item) => [item.id, item.samples])),
  };
}

export function emptyMeasurements(defaultSampleCount?: number, defaultMoldId?: string): ReportMeasurements {
  return { batches: BATCH_COLUMNS.map((column) => ({ batchNo: '', date: '',
    ...(defaultMoldId ? { moldId: defaultMoldId } : {}),
    ...(column === 0 && normalizeSampleCount(defaultSampleCount) !== undefined ? { sampleCount: defaultSampleCount } : {}),
  })), toolCodesByBatch: {}, samplesByItem: {} };
}

export function getReportRevision(report: MeasurementReport): Revision {
  const { revision } = report.snapshot;
  const { batches, toolCodesByBatch, samplesByItem } = report.measurements;
  const availableMolds = moldsForRevision(revision);
  return {
    ...revision,
    ...(report.measurements.moldCave !== undefined && { moldCave: report.measurements.moldCave }),
    batches: batches.map((batch) => ({ ...batch, moldId: batch.moldId ?? availableMolds[0]?.id })),
    toolCodesByBatch,
    items: revision.items.map((item) => {
      const change = report.snapshot.wordImport?.items[item.id]?.change;
      return {
        ...item,
        ...(change && {
          importedSpecChange: change, isChanged: true,
          revSymbol: change.symbol ? '△' + change.symbol : item.revSymbol,
          prevData: { spec: change.previousSpec, tool: item.tool, samples: [] },
        }),
        samples: samplesByItem[item.id] ?? [],
      };
    }),
  };
}
