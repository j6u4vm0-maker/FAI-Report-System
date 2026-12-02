import { BATCH_COLUMNS } from '@/lib/batchSamples';
import type { Revision } from '@/types/fai';

export type BatchViewMode = 'active' | 'all' | number;

/**
 * 依據各批案號、日期、設定樣品數、已填量測與量具代號，決定預設精簡檢視應顯示的批次欄位（至少顯示第 1 批）。
 */
export function getActiveBatchColumns(
  revision: Revision | null,
  lastFilled: readonly number[],
  revealedColumns: readonly number[] = []
): number[] {
  if (!revision) return [0];
  const toolCodes = Object.values(revision.toolCodesByBatch ?? {});
  const active = BATCH_COLUMNS.filter((col) => {
    if (revealedColumns.includes(col)) return true;
    const batch = revision.batches[col];
    if (batch?.batchNo?.trim() || batch?.date?.trim() || batch?.sampleCount !== undefined) return true;
    if ((lastFilled[col] ?? 0) > 0) return true;
    return toolCodes.some((codes) => Boolean(codes[col]?.trim()));
  });
  return active.length > 0 ? active : [0];
}

export function nextRevealableBatch(visibleColumns: readonly number[]): number | undefined {
  return BATCH_COLUMNS.find((col) => !visibleColumns.includes(col));
}
