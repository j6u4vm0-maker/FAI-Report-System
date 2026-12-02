'use client';

import { useEffect, useState } from 'react';
import type { EcSymbolConfig } from '@/types/fai';

interface EcSymbolsModalProps {
  open: boolean;
  initialSymbols: EcSymbolConfig[];
  onClose: () => void;
  onSave: (symbols: EcSymbolConfig[]) => void;
}

export function EcSymbolsModal({
  open,
  initialSymbols,
  onClose,
  onSave,
}: EcSymbolsModalProps) {
  const [rows, setRows] = useState<EcSymbolConfig[]>(initialSymbols);

  useEffect(() => {
    if (open) setRows(initialSymbols.map((s) => ({ ...s })));
  }, [open, initialSymbols]);

  if (!open) return null;

  const updateRow = (idx: number, patch: Partial<EcSymbolConfig>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <h2 className="text-base font-bold text-slate-900">🔺 設定設變符號 (1, 2, 3, 4)</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>

        <div className="max-h-80 overflow-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-slate-100">
              <tr>
                <th className="border p-1.5">編號</th>
                <th className="border p-1.5">本次變更</th>
                <th className="border p-1.5">設變單號</th>
                <th className="border p-1.5">日期</th>
                <th className="border p-1.5">說明</th>
                <th className="border p-1.5">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s, idx) => (
                <tr key={idx}>
                  <td className="border p-1">
                    <input
                      type="text"
                      value={s.num}
                      onChange={(e) => updateRow(idx, { num: e.target.value })}
                      className="w-12 rounded border px-1 py-0.5 text-center font-bold"
                    />
                  </td>
                  <td className="border p-1 text-center">
                    <input
                      type="checkbox"
                      checked={s.isCurrentChange}
                      onChange={(e) => updateRow(idx, { isCurrentChange: e.target.checked })}
                    />
                  </td>
                  <td className="border p-1">
                    <input
                      type="text"
                      value={s.ecnNo}
                      onChange={(e) => updateRow(idx, { ecnNo: e.target.value })}
                      className="w-24 rounded border px-1.5 py-0.5"
                    />
                  </td>
                  <td className="border p-1">
                    <input
                      type="text"
                      value={s.date}
                      onChange={(e) => updateRow(idx, { date: e.target.value })}
                      className="w-24 rounded border px-1.5 py-0.5"
                    />
                  </td>
                  <td className="border p-1">
                    <input
                      type="text"
                      value={s.note}
                      onChange={(e) => updateRow(idx, { note: e.target.value })}
                      className="w-full rounded border px-1.5 py-0.5"
                    />
                  </td>
                  <td className="border p-1 text-center">
                    <button
                      type="button"
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600 hover:underline"
                    >
                      刪除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex justify-between text-xs">
          <button
            type="button"
            onClick={() =>
              setRows((prev) => [
                ...prev,
                {
                  num: String(prev.length + 1),
                  isCurrentChange: false,
                  ecnNo: '',
                  date: '',
                  note: `設變符號 ${prev.length + 1}`,
                },
              ])
            }
            className="rounded border border-slate-300 px-3 py-1.5 font-semibold"
          >
            ＋ 新增符號
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-300 px-3 py-1.5 font-semibold"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(rows);
                onClose();
              }}
              className="rounded bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700"
            >
              儲存設定
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
