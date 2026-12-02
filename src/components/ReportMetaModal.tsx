'use client';

import { useEffect, useRef, useState } from 'react';
import { mergeMeasurements } from '@/lib/reportClient';
import { reportInspectionTools, STANDARD_INSPECTION_TOOLS } from '@/lib/reportLayout';
import type { BatchRecord, Revision, ToolDefinition } from '@/types/fai';

interface ReportMetaModalProps {
  open: boolean;
  currentRev: Revision | null;
  tools?: ToolDefinition[];
  onClose: () => void;
  onSave: (update: (revision: Revision) => Revision) => boolean;
}

export function ReportMetaModal({
  open,
  currentRev,
  tools,
  onClose,
  onSave,
}: ReportMetaModalProps) {
  const definitions = tools?.length ? tools : STANDARD_INSPECTION_TOOLS;
  const activeTools = currentRev ? reportInspectionTools(currentRev, definitions) : [];
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [toolCodes, setToolCodes] = useState<Record<string, string[]>>({});
  const baseline = useRef<{ batches: BatchRecord[]; toolCodesByBatch: Record<string, string[]> }>(null);

  useEffect(() => {
    if (!open || !currentRev) return;
    const initialBatches = Array.from({ length: 5 }, (_, i) => ({
      batchNo: currentRev.batches[i]?.batchNo || '',
      sampleCount: currentRev.batches[i]?.sampleCount,
      date: currentRev.batches[i]?.date || '',
    }));
    const nextCodes: Record<string, string[]> = { ...currentRev.toolCodesByBatch };
    for (const t of activeTools) {
      nextCodes[t.code] = Array.from(
        { length: Math.max(5, nextCodes[t.code]?.length ?? 0) },
        (_, i) => currentRev.toolCodesByBatch?.[t.code]?.[i] || ''
      );
    }
    baseline.current = { batches: initialBatches, toolCodesByBatch: nextCodes };
    setBatches(initialBatches);
    setToolCodes(nextCodes);
    // 視窗開啟後保留本次輸入，背景儲存更新報告時不重設表單。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentRev?.id]);

  if (!open || !currentRev) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-4xl rounded-xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <h2 className="text-base font-bold text-slate-900">📋 FAI 案號、量測日期與檢驗工具編號設定</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">✕</button>
        </div>

        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-slate-100">
              <tr>
                <th className="border p-1.5 text-left">項目</th>
                {[1, 2, 3, 4, 5].map((n) => (
                  <th key={n} className="border p-1.5 text-center">第 {n} 欄</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border p-1.5 font-semibold">FAI NO. FAI 案號</td>
                {batches.map((b, idx) => (
                  <td key={idx} className="border p-1">
                    <input
                      type="text"
                      placeholder="例: C105121404"
                      value={b.batchNo}
                      onChange={(e) =>
                        setBatches((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, batchNo: e.target.value } : x))
                        )
                      }
                      className="w-full rounded border px-1.5 py-1"
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <td className="border p-1.5 font-semibold">DATE 量測日期</td>
                {batches.map((b, idx) => (
                  <td key={idx} className="border p-1">
                    <input
                      type="text"
                      placeholder="例: 2016/12/22"
                      value={b.date}
                      onChange={(e) =>
                        setBatches((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, date: e.target.value } : x))
                        )
                      }
                      className="w-full rounded border px-1.5 py-1"
                    />
                  </td>
                ))}
              </tr>
              {activeTools.map((tool) => (
                <tr key={tool.code}>
                  <td className="border p-1.5 font-medium">
                    <span className="mr-1.5 font-bold text-blue-700">{tool.code}</span>
                    {tool.name}
                  </td>
                  {[0, 1, 2, 3, 4].map((cIdx) => (
                    <td key={cIdx} className="border p-1">
                      <input
                        type="text"
                        placeholder="儀器編號"
                        value={toolCodes[tool.code]?.[cIdx] || ''}
                        onChange={(e) =>
                          setToolCodes((prev) => ({
                            ...prev,
                            [tool.code]: (prev[tool.code] || ['', '', '', '', '']).map((v, i) =>
                              i === cIdx ? e.target.value : v
                            ),
                          }))
                        }
                        className="w-full rounded border px-1.5 py-1"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">
            取消
          </button>
          <button
            type="button"
            onClick={() => {
              const initial = baseline.current;
              if (!initial) return;
              const saved = onSave((revision) => {
                const { batches: mergedBatches, toolCodesByBatch } = mergeMeasurements(
                  { ...initial, samplesByItem: {} },
                  { batches, toolCodesByBatch: toolCodes, samplesByItem: {} },
                  { batches: revision.batches, toolCodesByBatch: revision.toolCodesByBatch ?? {}, samplesByItem: {} },
                );
                return { ...revision, batches: mergedBatches, toolCodesByBatch };
              });
              if (saved) onClose();
            }}
            className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            儲存設定
          </button>
        </div>
      </div>
    </div>
  );
}
