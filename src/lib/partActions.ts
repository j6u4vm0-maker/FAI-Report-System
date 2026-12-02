import { downloadExportReport, downloadPdfDrawingReport } from '@/lib/apiClient';
import { applyEcSymbolsConfigToRevision } from '@/lib/ecSymbolUtils';
import { renderBalloonDrawingPdfPage } from '@/lib/exportPdfClient';
import { createDefaultAppearanceItem } from '@/lib/reportLayout';
import { invalidateChangedReportSettings } from '@/lib/reportRecords';
import type {
  FaiHistoryEntry,
  FaiDatabase,
  GeneralTolerancePreset,
  Part,
  Revision,
  ToolDefinition,
} from '@/types/fai';

export function getRevisionNumber(revCode: string): number {
  const match = /^(?:ver\.?|v)\s*(\d+)$/i.exec(revCode.trim());
  const number = Number(match?.[1]);
  return Number.isSafeInteger(number) ? number : 0;
}

export function resolveRevisionToolCodes(rev: Revision): string[] {
  if (Array.isArray(rev.enabledToolCodes)) return rev.enabledToolCodes;

  const codes = new Set<string>(['E']);
  for (const item of rev.items) {
    if (item.tool.trim()) codes.add(item.tool.trim());
  }
  for (const [code, batchCodes] of Object.entries(rev.toolCodesByBatch || {})) {
    if (batchCodes.some((value) => value.trim())) codes.add(code);
  }
  return Array.from(codes);
}

export interface CreatePartInput {
  partName: string;
  drawingNo: string;
  generalTolPresetId: string;
  drawingUrl: string;
}

export function buildNewPart(input: CreatePartInput, defaultTool = 'C'): Part {
  const revId = `rev_${Date.now()}`;
  const cleanName = input.partName.trim();
  const cleanDrawing = input.drawingNo.trim() || cleanName;
  return {
    id: `part_${Date.now()}`,
    partNo: cleanName,
    partName: cleanName,
    drawingNo: cleanDrawing,
    activeRevisionId: revId,
    revisions: [
      {
        id: revId,
        revCode: 'Ver.1',
        ecnNo: '',
        revDate: new Date().toISOString().slice(0, 10).replace(/-/g, '/'),
        designer: '檢驗員',
        revNote: '初版建立',
        activeRevSymbol: '',
        generalTolPresetId: input.generalTolPresetId,
        drawingUrl: input.drawingUrl,
        drawingRotation: 0,
        balloonScale: 1,
        batches: Array.from({ length: 5 }, () => ({ batchNo: '', date: '' })),
        revCircles: [],
        ecSymbols: [],
        standardCompleted: false,
        enabledToolCodes: Array.from(new Set(['E', defaultTool])),
        items: [createDefaultAppearanceItem()],
      },
    ],
  };
}

export function updatePartAndRevisionsInDb(
  db: FaiDatabase,
  partId: string,
  partPatch: { partName: string; drawingNo: string },
  revPatches: Array<{ id: string; revCode: string; revDate: string }>
): FaiDatabase {
  const cleanName = partPatch.partName.trim();
  const cleanDrawing = partPatch.drawingNo.trim() || cleanName;
  const revMap = new Map(revPatches.map((r) => [r.id, r]));
  return {
    ...db,
    parts: db.parts.map((p) =>
      p.id !== partId
        ? p
        : {
            ...p,
            partNo: cleanName,
            partName: cleanName,
            drawingNo: cleanDrawing,
            revisions: p.revisions.map((r) => {
              const patch = revMap.get(r.id);
              if (!patch) return r;
              return {
                ...r,
                revCode: patch.revCode.trim() || r.revCode,
                revDate: patch.revDate.trim(),
              };
            }),
          }
    ),
  };
}

export function deleteRevisionFromDb(
  db: FaiDatabase,
  partId: string,
  revId: string
): { nextDb: FaiDatabase; nextRevId: string } | null {
  const targetPart = db.parts.find((p) => p.id === partId);
  if (!targetPart || targetPart.revisions.length <= 1) return null;
  const remainingRevs = targetPart.revisions.filter((r) => r.id !== revId);
  const nextRevId = remainingRevs[remainingRevs.length - 1].id;
  const nextDb: FaiDatabase = {
    ...db,
    parts: db.parts.map((p) =>
      p.id !== partId
        ? p
        : {
            ...p,
            activeRevisionId: p.activeRevisionId === revId ? nextRevId : p.activeRevisionId,
            revisions: remainingRevs,
          }
    ),
  };
  return { nextDb, nextRevId };
}

export function deletePartFromDb(
  db: FaiDatabase,
  partId: string
): { nextDb: FaiDatabase; nextPartId: string } | null {
  if (db.parts.length <= 1) return null;
  const remainingParts = db.parts.filter((p) => p.id !== partId);
  const nextPartId = remainingParts[0].id;
  return {
    nextDb: { ...db, parts: remainingParts },
    nextPartId,
  };
}

export function buildUpgradedRevision(currentPart: Part, currentRev: Revision): Revision {
  const nextIdx = Math.max(currentPart.revisions.length, ...currentPart.revisions.map((r) => getRevisionNumber(r.revCode))) + 1;
  const newRev: Revision = {
    ...currentRev,
    id: `rev_${Date.now()}`,
    revCode: `Ver.${nextIdx}`,
    standardCompleted: false,
    revDate: new Date().toISOString().slice(0, 10).replace(/-/g, '/'),
    enabledToolCodes: resolveRevisionToolCodes(currentRev),
    items: currentRev.items.map((it) => ({
      ...it,
      prevData: { spec: it.spec, tool: it.tool, samples: [...it.samples], revSymbol: it.revSymbol },
    })),
  };
  if (nextIdx !== 2) return newRev;

  const existingSymbol = currentRev.ecSymbols?.find((symbol) => symbol.num === '1');
  return applyEcSymbolsConfigToRevision(newRev, [{
    ecnNo: '',
    date: '',
    note: '設變符號 1',
    ...existingSymbol,
    num: '1',
    isCurrentChange: true,
  }]);
}

export async function exportFormattedReport(
  format: 'docx' | 'xlsx' | 'pdf',
  db: FaiDatabase,
  part: Part,
  rev: Revision,
  report?: { id: string; preset: GeneralTolerancePreset | null; tools: ToolDefinition[]; legacyJudgment?: boolean; history?: FaiHistoryEntry[]; historyNotes?: string; moldNo?: string; moldCave?: string },
): Promise<void> {
  const partLabel = (part.partNo || part.partName || 'Part').replace(/[\\/:*?"<>|]/g, '_');
  const reportLabel = report ? `_${report.id.replace(/^legacy:/, '既有報告_')}` : '';
  if (format === 'pdf') {
    const page = await renderBalloonDrawingPdfPage(rev);
    await downloadPdfDrawingReport(
      { part, rev, pages: [page], reportKey: reportLabel },
      `FAI球標圖面_${partLabel}_${rev.revCode}${reportLabel}`
    );
    return;
  }
  const preset = report ? report.preset : (
    db.settings.generalTolerancePresets.find((p) => p.id === rev.generalTolPresetId) ??
    db.settings.generalTolerancePresets[0] ??
    null);
  await downloadExportReport(
    format,
    { part, rev, preset, tools: report?.tools ?? db.settings.tools, reportKey: reportLabel, legacyJudgment: report?.legacyJudgment,
      history: report?.history, historyNotes: report?.historyNotes, moldNo: report?.moldNo, moldCave: report?.moldCave },
    `FAI報告_${partLabel}_${rev.revCode}${reportLabel}`
  );
}

export function applyGeneralTolPresetsToDb(
  db: FaiDatabase,
  partId: string,
  revId: string,
  nextPresets: GeneralTolerancePreset[],
  selectedId: string
): FaiDatabase {
  return invalidateChangedReportSettings(db, {
    ...db,
    settings: { ...db.settings, generalTolerancePresets: nextPresets },
    parts: db.parts.map((p) =>
      p.id !== partId
        ? p
        : {
            ...p,
            revisions: p.revisions.map((r) =>
              r.id === revId ? { ...r, generalTolPresetId: selectedId, standardCompleted: false } : r
            ),
          }
    ),
  });
}

export function applyToolsConfigToDb(
  db: FaiDatabase,
  partId: string,
  revId: string,
  nextTools: ToolDefinition[],
  nextDefaultTool: string,
  enabledToolCodes: string[]
): FaiDatabase {
  return invalidateChangedReportSettings(db, {
    ...db,
    settings: { ...db.settings, tools: nextTools, defaultTool: nextDefaultTool },
    parts: db.parts.map((p) =>
      p.id !== partId
        ? p
        : {
            ...p,
            revisions: p.revisions.map((r) =>
              r.id !== revId
                ? r
                : { ...r, enabledToolCodes }
            ),
          }
    ),
  });
}
