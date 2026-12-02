import { buildFai007cDocx } from '@/lib/exportFai007cDocx';
import type { FaiHistoryEntry, GeneralTolerancePreset, Part, Revision, ToolDefinition } from '@/types/fai';

export function buildReportDocxBuffer(
  part: Part,
  revision: Revision,
  preset: GeneralTolerancePreset | null | undefined,
  tools?: ToolDefinition[],
  legacyJudgment = false,
  history: FaiHistoryEntry[] = [],
  historyNotes = '',
  moldNo = '',
  moldCave = '',
): Buffer {
  return buildFai007cDocx(part, revision, preset ?? null, tools, {
    measurementReport: true, legacyJudgment, history, historyNotes, moldNo, moldCave,
  });
}
