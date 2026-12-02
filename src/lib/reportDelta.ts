import type { BatchRecord, ReportMeasurements } from '@/types/fai';

export interface ReportMeasurementsDelta {
  moldCave?: string;
  batches?: Array<{ index: number; batch: BatchRecord }>;
  toolCodesByBatch?: Record<string, string[]>;
  samplesByItem?: Record<string, string[]>;
}

function sameTextArray(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  const la = a ?? [];
  const lb = b ?? [];
  const max = Math.max(la.length, lb.length);
  for (let i = 0; i < max; i++) {
    if ((la[i] ?? '') !== (lb[i] ?? '')) return false;
  }
  return true;
}

function sameBatch(a: BatchRecord | undefined, b: BatchRecord | undefined): boolean {
  if (a === b) return true;
  return (
    (a?.batchNo ?? '') === (b?.batchNo ?? '') &&
    (a?.date ?? '') === (b?.date ?? '') &&
    a?.sampleCount === b?.sampleCount &&
    a?.moldId === b?.moldId
  );
}

/**
 * 計算兩份量測資料間的差量 Patch，僅傳送實際變更之批號欄、儀器編號或尺寸樣品陣列。
 */
export function computeMeasurementsDelta(
  baseline: ReportMeasurements,
  next: ReportMeasurements
): ReportMeasurementsDelta {
  const delta: ReportMeasurementsDelta = {};
  if (next.moldCave !== baseline.moldCave && next.moldCave !== undefined) {
    delta.moldCave = next.moldCave;
  }

  const batchCount = Math.max(baseline.batches.length, next.batches.length);
  const changedBatches: Array<{ index: number; batch: BatchRecord }> = [];
  for (let index = 0; index < batchCount; index++) {
    const nextBatch = next.batches[index] ?? { batchNo: '', date: '' };
    if (!sameBatch(baseline.batches[index], nextBatch)) {
      changedBatches.push({ index, batch: nextBatch });
    }
  }
  if (changedBatches.length) delta.batches = changedBatches;

  const toolCodes: Record<string, string[]> = {};
  const toolKeys = new Set([...Object.keys(baseline.toolCodesByBatch), ...Object.keys(next.toolCodesByBatch)]);
  for (const key of toolKeys) {
    const prevArr = baseline.toolCodesByBatch[key];
    const nextArr = next.toolCodesByBatch[key] ?? [];
    if (!sameTextArray(prevArr, nextArr)) toolCodes[key] = nextArr;
  }
  if (Object.keys(toolCodes).length) delta.toolCodesByBatch = toolCodes;

  const samples: Record<string, string[]> = {};
  const itemKeys = new Set([...Object.keys(baseline.samplesByItem), ...Object.keys(next.samplesByItem)]);
  for (const itemId of itemKeys) {
    const prevArr = baseline.samplesByItem[itemId];
    const nextArr = next.samplesByItem[itemId] ?? [];
    if (prevArr !== nextArr && !sameTextArray(prevArr, nextArr)) {
      samples[itemId] = nextArr;
    }
  }
  if (Object.keys(samples).length) delta.samplesByItem = samples;

  return delta;
}

export function applyMeasurementsDelta(
  current: ReportMeasurements,
  delta: ReportMeasurementsDelta
): ReportMeasurements {
  let batches = current.batches;
  if (delta.batches?.length) {
    const maxLen = Math.max(current.batches.length, ...delta.batches.map((entry) => entry.index + 1));
    batches = Array.from({ length: maxLen }, (_, idx) => current.batches[idx] ?? { batchNo: '', date: '' });
    for (const entry of delta.batches) {
      batches[entry.index] = entry.batch;
    }
  }
  return {
    ...current,
    ...(delta.moldCave !== undefined && { moldCave: delta.moldCave }),
    batches,
    toolCodesByBatch: delta.toolCodesByBatch
      ? { ...current.toolCodesByBatch, ...delta.toolCodesByBatch }
      : current.toolCodesByBatch,
    samplesByItem: delta.samplesByItem
      ? { ...current.samplesByItem, ...delta.samplesByItem }
      : current.samplesByItem,
  };
}

/**
 * 估算兩次修改之間的差異儲存格數量，決定 Ctrl+Z 復原堆疊是否要合併連續打字。
 */
export function countEditedMeasurementSlots(before: ReportMeasurements, after: ReportMeasurements): number {
  let changed = 0;
  if (before.batches !== after.batches) {
    const maxB = Math.max(before.batches.length, after.batches.length);
    for (let i = 0; i < maxB; i++) {
      if (!sameBatch(before.batches[i], after.batches[i])) changed++;
    }
  }
  if (before.toolCodesByBatch !== after.toolCodesByBatch) changed++;
  for (const itemId of new Set([...Object.keys(before.samplesByItem), ...Object.keys(after.samplesByItem)])) {
    const a = before.samplesByItem[itemId] ?? [];
    const b = after.samplesByItem[itemId] ?? [];
    if (a === b) continue;
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max; i++) {
      if ((a[i] ?? '') !== (b[i] ?? '')) changed++;
      if (changed > 2) return changed;
    }
  }
  return changed;
}
