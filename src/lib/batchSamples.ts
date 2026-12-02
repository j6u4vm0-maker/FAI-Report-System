import type { BatchRecord, DimensionItem, Revision } from '@/types/fai';

export const BATCH_COLUMN_COUNT = 5;
export const SAMPLES_PER_BATCH = 4;
export const DEFAULT_SAMPLE_COUNT = 1;
// 舊資料索引配置的邊界；不是每批樣品數上限。
export const LEGACY_SAMPLE_INDEX_BOUNDARY = 80;
export const LEGACY_SAMPLE_SLOTS = BATCH_COLUMN_COUNT * SAMPLES_PER_BATCH;
const PREVIOUS_MAX_SAMPLES = 20;
const PREVIOUS_TOTAL_SLOTS = BATCH_COLUMN_COUNT * PREVIOUS_MAX_SAMPLES;
export const BATCH_COLUMNS = Array.from({ length: BATCH_COLUMN_COUNT }, (_, index) => index);

export function normalizeSampleCount(count: unknown): number | undefined {
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 1
    ? count
    : undefined;
}

export function sampleCountFromMoldCave(value: string | undefined): number | undefined {
  return value !== undefined && /^\d+$/.test(value.trim()) ? normalizeSampleCount(Number(value)) : undefined;
}

export function parseMoldCaveCount(moldCave: string | undefined): number | undefined {
  return sampleCountFromMoldCave(moldCave?.normalize('NFKC').replace(/\s*穴\s*$/, ''));
}

export function maxSampleRowsForLength(length: number): number {
  if (length <= 0) return 0;
  if (length <= LEGACY_SAMPLE_SLOTS) return SAMPLES_PER_BATCH;
  if (length <= PREVIOUS_TOTAL_SLOTS) return PREVIOUS_MAX_SAMPLES;
  if (length <= LEGACY_SAMPLE_INDEX_BOUNDARY * BATCH_COLUMN_COUNT) return LEGACY_SAMPLE_INDEX_BOUNDARY;
  return LEGACY_SAMPLE_INDEX_BOUNDARY + Math.ceil((length - LEGACY_SAMPLE_INDEX_BOUNDARY * BATCH_COLUMN_COUNT) / BATCH_COLUMN_COUNT);
}

// 保留舊資料索引：1–4 件、5–20 件及 21–80 件；第 81 件起仍可接續新增。
export function getSampleIndex(column: number, row: number): number {
  if (row >= LEGACY_SAMPLE_INDEX_BOUNDARY) return LEGACY_SAMPLE_INDEX_BOUNDARY * BATCH_COLUMN_COUNT + (row - LEGACY_SAMPLE_INDEX_BOUNDARY) * BATCH_COLUMN_COUNT + column;
  if (row < SAMPLES_PER_BATCH) return column * SAMPLES_PER_BATCH + row;
  if (row < PREVIOUS_MAX_SAMPLES) return LEGACY_SAMPLE_SLOTS
    + column * (PREVIOUS_MAX_SAMPLES - SAMPLES_PER_BATCH) + row - SAMPLES_PER_BATCH;
  return PREVIOUS_TOTAL_SLOTS + column * (LEGACY_SAMPLE_INDEX_BOUNDARY - PREVIOUS_MAX_SAMPLES) + row - PREVIOUS_MAX_SAMPLES;
}

export function readSample(samples: readonly string[], column: number, row: number): string {
  return String(samples[getSampleIndex(column, row)] ?? '');
}

export function writeSample(samples: readonly string[], column: number, row: number, value: string): string[] {
  const index = getSampleIndex(column, row);
  const length = Math.max(LEGACY_SAMPLE_SLOTS, samples.length, index + 1);
  if (!Number.isSafeInteger(index) || index >= 2 ** 32 - 1) throw new Error('樣品編號超出可儲存範圍。');
  const updated = Array.from({ length }, (_, i) => samples[i] ?? '');
  updated[index] = value;
  return updated;
}

export function hasSampleValue(value: string): boolean {
  return value.trim() !== '';
}

export function findLastFilledSample(items: readonly DimensionItem[], column: number): number {
  const maxLength = Math.max(0, ...items.map((item) => item.samples.length));
  const maxRows = maxSampleRowsForLength(maxLength);
  for (let row = maxRows - 1; row >= 0; row--) {
    if (items.some((item) => hasSampleValue(readSample(item.samples, column, row)))) return row + 1;
  }
  return 0;
}

export function sampleRowsForBatch(batch: BatchRecord | undefined, lastFilled: number): number {
  return Math.max(normalizeSampleCount(batch?.sampleCount) ?? DEFAULT_SAMPLE_COUNT, lastFilled);
}

export function getReportSampleRows(revision: Revision): number {
  return Math.max(
    DEFAULT_SAMPLE_COUNT,
    ...BATCH_COLUMNS.map((column) => sampleRowsForBatch(revision.batches[column], findLastFilledSample(revision.items, column))),
  );
}

export function countMissingBatchSamples(items: readonly DimensionItem[], column: number, batch: BatchRecord | undefined): number {
  const required = normalizeSampleCount(batch?.sampleCount);
  if (!batch?.batchNo?.trim() || required === undefined) return 0;
  return items.reduce((total, item) => {
    let missing = 0;
    for (let row = 0; row < required; row++) {
      if (!hasSampleValue(readSample(item.samples, column, row))) missing++;
    }
    return total + missing;
  }, 0);
}
