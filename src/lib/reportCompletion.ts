import { BATCH_COLUMNS, countMissingBatchSamples, findLastFilledSample, normalizeSampleCount, readSample } from '@/lib/batchSamples';
import { getReportRevision } from '@/lib/reportRecords';
import { normalizeToWesternDate, specificationForBatch, usesVisualEntry } from '@/lib/reportLayout';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import type { MeasurementReport } from '@/types/fai';

export function reportCompletionIssues(report: MeasurementReport): string[] {
  const issues: string[] = [];
  const revision = getReportRevision(report);
  if (report.snapshot.wordImport && !revision.standardCompleted) issues.push('請先完成匯入報告的圖面檢驗標準。');
  if (report.snapshot.syncState?.pendingItemIds.length) issues.push('請先確認標準變更的項目。');
  if (!revision.batches.some((batch) => batch.batchNo.trim())) issues.push('請至少填寫一個 FAI 案號。');
  for (const column of BATCH_COLUMNS) {
    const batch = revision.batches[column];
    const filled = findLastFilledSample(revision.items, column);
    if (!batch?.batchNo.trim()) {
      if (filled || batch?.date.trim() || batch?.sampleCount
          || Object.values(revision.toolCodesByBatch ?? {}).some((codes) => codes[column]?.trim())) {
        issues.push(`第 ${column + 1} 欄已有資料，請填寫 FAI 案號。`);
      }
      continue;
    }
    const required = normalizeSampleCount(batch.sampleCount);
    const date = normalizeToWesternDate(batch.date, batch.batchNo, revision.revDate).match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
    if (!date || !validDate(Number(date[1]), Number(date[2]), Number(date[3]))) issues.push(`第 ${column + 1} 批請填寫有效的量測日期。`);
    if (!required) issues.push(`第 ${column + 1} 批請選擇樣品數。`);
    if (required && filled > required) issues.push(`第 ${column + 1} 批已有超出樣品數的資料，請確認件數。`);
    const missing = countMissingBatchSamples(revision.items, column, batch);
    if (missing) issues.push(`第 ${column + 1} 批漏填 ${missing} 格。`);
    for (const item of revision.items) {
      const spec = parseAndComputeSpec(specificationForBatch(item, column), report.snapshot.preset);
      const visual = usesVisualEntry(item);
      const invalid: number[] = [];
      for (let row = 0; row < (required ?? 0); row++) {
        if (evaluateMeasurement(readSample(item.samples, column, row), spec, visual, false, item.tool) === 'INVALID') invalid.push(row + 1);
      }
      if (invalid.length) issues.push(`第 ${column + 1} 批第 ${item.no} 項格式或規格有誤（樣品 ${invalid.join('、')}）。`);
    }
  }
  return issues;
}

function validDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
