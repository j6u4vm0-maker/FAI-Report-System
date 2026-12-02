import { BATCH_COLUMNS, DEFAULT_SAMPLE_COUNT, findLastFilledSample, readSample, writeSample } from '@/lib/batchSamples';
import { readGridSample, writeGridSample } from '@/lib/sampleGrid';
import { specificationForBatch } from '@/lib/reportLayout';
import type { Revision } from '@/types/fai';

/** A temporary single-case view; persisted data always keeps its original five-case layout. */
export function caseGridRevision(revision: Revision, column: number): Revision {
  const count = Math.max(revision.batches[column]?.sampleCount ?? DEFAULT_SAMPLE_COUNT, findLastFilledSample(revision.items, column));
  return {
    ...revision,
    batches: BATCH_COLUMNS.map(index => index === 0 ? { ...revision.batches[column], sampleCount: count } : { batchNo:'', date:'' }),
    toolCodesByBatch: Object.fromEntries(Object.entries(revision.toolCodesByBatch ?? {}).map(([code, values]) => [code, [values[column] ?? '', '', '', '', '']])),
    items: revision.items.map(item => {
      let samples: string[] = [];
      for (let row = 0; row < count; row++) {
        const value = readSample(item.samples, column, row);
        if (value) samples = writeGridSample(samples, row, value);
      }
      return { ...item, spec: specificationForBatch(item, column), samples,
        importedSpecChange: item.importedSpecChange ? { ...item.importedSpecChange, batchVersions:[item.importedSpecChange.batchVersions[column], '', '', '', ''] } : undefined };
    }),
  };
}

export function applyCaseGridChanges(original: Revision, updated: Revision, column: number): Revision {
  const byId = new Map(updated.items.map(item => [item.id, item]));
  const count = Math.max(updated.batches[0]?.sampleCount ?? 0, findLastFilledSample(original.items, column));
  return { ...original, items: original.items.map(item => {
    const grid = byId.get(item.id);
    if (!grid) return item;
    let samples = item.samples;
    for (let row = 0; row < count; row++) {
      const value = readGridSample(grid.samples, 0, row);
      if (value !== readSample(samples, column, row)) samples = writeSample(samples, column, row, value);
    }
    return samples === item.samples ? item : { ...item, samples };
  }) };
}
