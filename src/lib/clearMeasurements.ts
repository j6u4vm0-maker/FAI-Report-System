import { isAppearanceItem } from '@/lib/reportLayout';
import {
  BATCH_COLUMN_COUNT,
  LEGACY_SAMPLE_SLOTS,
  LEGACY_SAMPLE_INDEX_BOUNDARY,
  findLastFilledSample,
  getSampleIndex,
} from '@/lib/batchSamples';
import type { BatchRecord, DimensionItem, Revision } from '@/types/fai';

export type ClearScope = 'all' | 0 | 1 | 2 | 3 | 4;

export interface ClearableColumnInfo {
  colIdx: 0 | 1 | 2 | 3 | 4;
  batchNo: string;
  hasData: boolean;
}

function isValidBatchIndex(scope: ClearScope): scope is 0 | 1 | 2 | 3 | 4 {
  return (
    typeof scope === 'number' &&
    Number.isInteger(scope) &&
    scope >= 0 &&
    scope < BATCH_COLUMN_COUNT
  );
}

function clearItemSamplesForScope(item: DimensionItem, scope: ClearScope): DimensionItem {
  // 使用者設定保留第 1 項「外觀」狀態，僅清除第 2 項起的尺寸量測數值
  if (isAppearanceItem(item)) return item;
  const slotCount = Math.max(LEGACY_SAMPLE_SLOTS, item.samples.length);
  if (scope === 'all') {
    return { ...item, samples: Array<string>(slotCount).fill('') };
  }
  const nextSamples = Array.from({ length: slotCount }, (_, idx) => item.samples[idx] ?? '');
  const rows = Math.max(LEGACY_SAMPLE_INDEX_BOUNDARY, LEGACY_SAMPLE_INDEX_BOUNDARY + Math.ceil((slotCount - LEGACY_SAMPLE_INDEX_BOUNDARY * BATCH_COLUMN_COUNT) / BATCH_COLUMN_COUNT));
  for (let row = 0; row < rows; row++) {
    const index = getSampleIndex(scope, row);
    if (index < slotCount) nextSamples[index] = '';
  }
  return { ...item, samples: nextSamples };
}

function clearBatchesForScope(batches: BatchRecord[], scope: ClearScope): BatchRecord[] {
  return Array.from({ length: BATCH_COLUMN_COUNT }, (_, idx) => {
    if (scope === 'all' || idx === scope) {
      return { batchNo: '', date: '' };
    }
    return {
      batchNo: batches[idx]?.batchNo ?? '',
      date: batches[idx]?.date ?? '',
      sampleCount: batches[idx]?.sampleCount,
      ...(batches[idx]?.moldId !== undefined && { moldId: batches[idx].moldId }),
    };
  });
}

function clearToolCodesForScope(
  toolCodesByBatch: Record<string, string[]> | undefined,
  scope: ClearScope
): Record<string, string[]> {
  if (scope === 'all' || !toolCodesByBatch) return {};
  const nextCodes: Record<string, string[]> = {};
  for (const [toolCode, codes] of Object.entries(toolCodesByBatch)) {
    const slotCount = Math.max(BATCH_COLUMN_COUNT, codes.length);
    const nextRow = Array.from({ length: slotCount }, (_, idx) => codes[idx] ?? '');
    nextRow[scope] = '';
    nextCodes[toolCode] = nextRow;
  }
  return nextCodes;
}

/** 檢視目前版次各量測欄是否含有可清除的資料（不含保留的第 1 項外觀）。 */
export function getClearableColumnsInfo(rev: Revision): ClearableColumnInfo[] {
  const cols: Array<0 | 1 | 2 | 3 | 4> = [0, 1, 2, 3, 4];
  const dimensionItems = rev.items.filter((item) => !isAppearanceItem(item));
  return cols.map((colIdx) => {
    const batch = rev.batches[colIdx];
    const batchNo = (batch?.batchNo ?? '').trim();
    const hasHeader = batchNo !== '' || (batch?.date ?? '').trim() !== '' || batch?.sampleCount !== undefined;
    const hasToolCode = Object.values(rev.toolCodesByBatch ?? {}).some(
      (arr) => (arr?.[colIdx] ?? '').trim() !== ''
    );
    const hasSample = findLastFilledSample(dimensionItems, colIdx) > 0;
    return { colIdx, batchNo, hasData: hasHeader || hasToolCode || hasSample };
  });
}

/**
 * 清除指定欄或全部 5 欄的尺寸量測數值、FAI 案號/日期與儀器編號，
 * 同時保留第 1 項「外觀」與各項目規格、工具、重點/設變及前版紀錄。
 */
export function clearRevisionMeasurements(rev: Revision, scope: ClearScope): Revision {
  if (scope !== 'all' && !isValidBatchIndex(scope)) return rev;
  return {
    ...rev,
    batches: clearBatchesForScope(rev.batches, scope),
    toolCodesByBatch: clearToolCodesForScope(rev.toolCodesByBatch, scope),
    items: rev.items.map((item) => clearItemSamplesForScope(item, scope)),
  };
}
