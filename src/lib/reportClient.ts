import type { BatchRecord, ReportMeasurements, ReportSnapshot } from '@/types/fai';

export interface ResumePreview {
  version: number;
  standardToken: string;
  snapshot: ReportSnapshot;
}

export class ReportRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function requestReport<T>(suffix = '', options?: RequestInit, endpoint = '/api/reports'): Promise<T> {
  const response = await fetch(`${endpoint}${suffix}`, { cache: 'no-store', ...options });
  const result = await response.json();
  if (!response.ok) throw new ReportRequestError(result.error || '報告資料處理失敗', response.status);
  return result as T;
}

export function reportRequest(method: 'POST' | 'PATCH' | 'DELETE', payload: object): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
}

// 只把本頁實際改過的欄位套到新版。兩頁改到同一格時保留本頁內容並停止自動覆寫。
export function mergeMeasurements(base: ReportMeasurements, local: ReportMeasurements, remote: ReportMeasurements): ReportMeasurements {
  function mergeField<T>(before: T, here: T, there: T): T {
    if (here === before) return there;
    if (there === before || here === there) return here;
    throw new Error('同一個量測欄位已由其他頁面修改。本頁輸入仍保留，請先記下內容並與其他填報人確認。');
  }

  function mergeTextColumns(before: Record<string, string[]>, here: Record<string, string[]>, there: Record<string, string[]>): Record<string, string[]> {
    const keys = new Set([...Object.keys(before), ...Object.keys(here), ...Object.keys(there)]);
    return Object.fromEntries([...keys].map((key) => {
      const old = Object.hasOwn(before, key) ? before[key] : [];
      const local = Object.hasOwn(here, key) ? here[key] : [];
      const remote = Object.hasOwn(there, key) ? there[key] : [];
      const length = Math.max(old.length, local.length, remote.length);
      return [key, Array.from({ length }, (_, i) => mergeField(old[i] ?? '', local[i] ?? '', remote[i] ?? ''))];
    }));
  }

  const batches = Array.from(
    { length: Math.max(base.batches.length, local.batches.length, remote.batches.length) },
    (_, i): BatchRecord => {
      const [before, here, there] = [base.batches[i], local.batches[i], remote.batches[i]];
      return {
        batchNo: mergeField(before?.batchNo ?? '', here?.batchNo ?? '', there?.batchNo ?? ''),
        date: mergeField(before?.date ?? '', here?.date ?? '', there?.date ?? ''),
        sampleCount: mergeField(before?.sampleCount, here?.sampleCount, there?.sampleCount),
      };
    },
  );
  return {
    ...([base, local, remote].some((entry) => entry.moldCave !== undefined) && {
      moldCave: mergeField(base.moldCave, local.moldCave, remote.moldCave),
    }),
    batches,
    toolCodesByBatch: mergeTextColumns(base.toolCodesByBatch, local.toolCodesByBatch, remote.toolCodesByBatch),
    samplesByItem: mergeTextColumns(base.samplesByItem, local.samplesByItem, remote.samplesByItem),
  };
}
