import { BATCH_COLUMN_COUNT, getSampleIndex, LEGACY_SAMPLE_INDEX_BOUNDARY, readSample } from '@/lib/batchSamples';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';

export const SAMPLE_GRID_ROWS = 4;
export const SAMPLE_GRID_COLUMNS = 5;
export const SAMPLE_GRID_CAPACITY = SAMPLE_GRID_ROWS * SAMPLE_GRID_COLUMNS;

const LEGACY_GRID_SLOTS = LEGACY_SAMPLE_INDEX_BOUNDARY * BATCH_COLUMN_COUNT;
const MAX_BULK_RESULT_BYTES = 16 * 1024 * 1024;

export function normalizeGridSampleCount(count: unknown): number | undefined {
  return typeof count === 'number' && Number.isSafeInteger(count) && count > 0 ? count : undefined;
}

// The original 80 samples keep their exact storage positions. Grid-only samples
// continue after the five legacy columns so they cannot overlap existing data.
function gridStorageIndex(column: number, row: number): number {
  return column === 0 && row >= LEGACY_SAMPLE_INDEX_BOUNDARY
    ? LEGACY_GRID_SLOTS + (row - LEGACY_SAMPLE_INDEX_BOUNDARY)
    : getSampleIndex(column, row);
}

export function readGridSample(samples: readonly string[], column: number, row: number): string {
  return samples[gridStorageIndex(column, row)] ?? '';
}

export function writeGridSample(samples: readonly string[], row: number, value: string): string[] {
  const updated = [...samples];
  setGridSample(updated, 0, row, value);
  while (updated.length && !updated[updated.length - 1]) updated.pop();
  return updated;
}

function setGridSample(samples: string[], column: number, row: number, value: string) {
  const index = gridStorageIndex(column, row);
  if (index >= samples.length && !value) return;
  if (!Number.isSafeInteger(index) || index >= 2 ** 32 - 1) throw new Error('此樣品編號超出可儲存的範圍。');
  while (samples.length < index) samples.push('');
  samples[index] = value;
}

export function* filledGridSamples(samples: readonly string[], column = 0) {
  for (let row = 0; row < LEGACY_SAMPLE_INDEX_BOUNDARY; row++) {
    const value = readSample(samples, column, row);
    if (value.trim()) yield { row, value };
  }
  if (column === 0) for (let index = LEGACY_GRID_SLOTS; index < samples.length; index++) {
    const value = samples[index] ?? '';
    if (value.trim()) yield { row: index - LEGACY_GRID_SLOTS + LEGACY_SAMPLE_INDEX_BOUNDARY, value };
  }
}

export function lastFilledGridSample(items: readonly { samples: readonly string[] }[]): number {
  let last = 0;
  for (const item of items) for (const { row } of filledGridSamples(item.samples)) last = Math.max(last, row + 1);
  return last;
}

export function gridSampleRow(blockStart: number, row: number, column: number): number {
  return blockStart + column * SAMPLE_GRID_ROWS + row;
}

export function sampleGridBlocks(count: number, firstBlock = 0, maxBlocks = Infinity) {
  if (count !== 0 && normalizeGridSampleCount(count) === undefined) throw new Error('樣品數必須為正整數。');
  const total = Math.ceil(count / SAMPLE_GRID_CAPACITY);
  return Array.from({ length: Math.max(0, Math.min(maxBlocks, total - firstBlock)) }, (_, index) => {
    const start = (firstBlock + index) * SAMPLE_GRID_CAPACITY;
    const end = start + Math.min(SAMPLE_GRID_CAPACITY, count - start);
    return { start, end, columns: Math.ceil((end - start) / SAMPLE_GRID_ROWS) };
  });
}

const appearance = parseAndComputeSpec('外觀', null);

export function appearanceCounts(samples: readonly string[], column: number, total: number) {
  let ok = 0, ng = 0;
  for (const { row, value } of filledGridSamples(samples, column)) {
    if (row >= total) break;
    const status = evaluateMeasurement(value, appearance, true);
    if (status === 'OK') ok++;
    if (status === 'NG') ng++;
  }
  return { ok, ng, unfilled: total - ok - ng };
}

/** Preserve existing OK/NG locations where possible, then fill the remaining sample positions in order. */
export function fillAppearanceCounts(samples: readonly string[], column: number, total: number, ok: number, ng: number): string[] {
  if (!Number.isInteger(column) || column < 0 || column >= 5) throw new Error('請選擇有效的案號欄位。');
  if (normalizeGridSampleCount(total) === undefined) throw new Error('請先輸入樣品數。');
  if (![ok, ng].every((value) => Number.isSafeInteger(value) && value >= 0)) throw new Error('OK 與 NG 數量必須是 0 以上的整數。');
  if (ok + ng !== total) throw new Error(`OK 與 NG 合計必須等於樣品數 ${total} 件。`);
  // Each serialized "OK"/"NG" value uses five bytes including the separator.
  if (total > Math.floor(MAX_BULK_RESULT_BYTES / 5)) throw new Error('一次快填的資料過大，請分次填寫量測結果。');
  for (const { row } of filledGridSamples(samples, column)) if (row >= total) {
    throw new Error('已有超過所選樣品數的外觀結果，請先調整樣品數。');
  }
  const values: string[] = Array(total).fill('');
  let remainingOk = ok, remainingNg = ng;
  for (let row = 0; row < total; row++) {
    const status = evaluateMeasurement(readGridSample(samples, column, row), appearance, true);
    if (status === 'OK' && remainingOk > 0) { values[row] = 'OK'; remainingOk--; }
    if (status === 'NG' && remainingNg > 0) { values[row] = 'NG'; remainingNg--; }
  }
  for (let row = 0; row < total; row++) if (!values[row]) {
    values[row] = remainingOk > 0 ? 'OK' : 'NG';
    if (remainingOk > 0) remainingOk--; else remainingNg--;
  }
  const updated = [...samples];
  for (const [row, value] of values.entries()) setGridSample(updated, column, row, value);
  return updated;
}
