import { reportInspectionTools } from '@/lib/reportLayout';
import { emptyMeasurements } from '@/lib/reportRecords';
import type { BatchRecord, MeasurementReport, ReportMeasurements, ReportSnapshot, ReportSummary } from '@/types/fai';

export type ReportCopyMode = 'blank' | 'retain';

export interface ReportCopyPreview {
  source: ReportSummary & { version: number };
  standardToken: string;
  differences: string[];
  batches: BatchRecord[];
}

export interface ReportCopyInput {
  sourceId: string;
  sourceVersion: number;
  standardToken: string;
  name: string;
  mode: ReportCopyMode;
}

export function reportCopyDifferences(previous: ReportSnapshot, next: ReportSnapshot): string[] {
  const differences: string[] = [];
  if (previous.revision.drawingUrl !== next.revision.drawingUrl
      || previous.revision.drawingRotation !== next.revision.drawingRotation) differences.push('圖面或圖面方向已變更');
  if (JSON.stringify(previous.preset) !== JSON.stringify(next.preset)) differences.push('一般公差規則已變更');
  if (JSON.stringify(reportInspectionTools(previous.revision, previous.tools))
      !== JSON.stringify(reportInspectionTools(next.revision, next.tools))) differences.push('量具設定已變更');
  if (JSON.stringify(previous.revision.ecSymbols) !== JSON.stringify(next.revision.ecSymbols)) differences.push('設變符號設定已變更');
  if (JSON.stringify(previous.revision.molds ?? previous.molds) !== JSON.stringify(next.revision.molds ?? next.molds)) differences.push('模具編號或模穴數已變更');
  const oldItems = new Map(previous.revision.items.map((item) => [item.id, item]));
  const ids = new Set(next.revision.items.map((item) => item.id));
  for (const item of next.revision.items) {
    const old = oldItems.get(item.id);
    if (!old) differences.push(`新增第 ${item.no} 項 · ${item.spec}`);
    else if (JSON.stringify(old) !== JSON.stringify(item)) differences.push(`第 ${item.no} 項已變更 · ${old.spec} → ${item.spec}`);
  }
  for (const item of previous.revision.items) {
    if (!ids.has(item.id)) differences.push(`移除原第 ${item.no} 項 · ${item.spec}（原量測紀錄會保留）`);
  }
  return differences;
}

export function copyReportMeasurements(source: MeasurementReport, mode: ReportCopyMode): ReportMeasurements {
  if (mode === 'retain') return structuredClone(source.measurements);
  return {
    ...emptyMeasurements(),
    batches: source.measurements.batches.map((batch) => ({ batchNo: '', date: '', sampleCount: batch.sampleCount, moldId: batch.moldId })),
    toolCodesByBatch: structuredClone(source.measurements.toolCodesByBatch),
  };
}
