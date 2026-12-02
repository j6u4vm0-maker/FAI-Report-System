'use client';

import { useEffect, useState } from 'react';
import { STANDARD_INSPECTION_TOOLS } from '@/lib/reportLayout';
import type { ToolDefinition } from '@/types/fai';

interface ToolSettingsModalProps {
  open: boolean;
  tools: ToolDefinition[];
  defaultTool: string;
  enabledToolCodes: string[];
  onClose: () => void;
  onSave: (nextTools: ToolDefinition[], nextDefaultTool: string, enabledToolCodes: string[]) => Promise<boolean>;
}

export function ToolSettingsModal({
  open,
  tools,
  defaultTool,
  enabledToolCodes,
  onClose,
  onSave,
}: ToolSettingsModalProps) {
  const [rows, setRows] = useState<ToolDefinition[]>([]);
  const [defCode, setDefCode] = useState<string>('C');
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRows(tools.map((t) => ({ ...t })));
    setDefCode(defaultTool || tools[0]?.code || 'C');
    setSelectedCodes([...enabledToolCodes]);
  }, [open, tools, defaultTool, enabledToolCodes]);

  if (!open) return null;

  const updateRow = (idx: number, patch: Partial<ToolDefinition>) => {
    const oldCode = rows[idx]?.code;
    if (patch.code !== undefined && oldCode && patch.code !== oldCode) {
      setSelectedCodes((prev) => prev.map((code) => (code === oldCode ? patch.code as string : code)));
      if (defCode === oldCode) setDefCode(patch.code);
    }
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <fieldset disabled={saving} className="min-w-0">
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <h2 className="text-base font-bold text-slate-900">🛠️ 檢驗工具代號 & 小數位數設定</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>

        <div className="mb-3 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <label className="font-semibold text-slate-700">新增項次預設工具：</label>
            <select
              value={defCode}
              onChange={(e) => setDefCode(e.target.value)}
              className="rounded border border-slate-300 px-2 py-1 font-bold"
            >
              {rows.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.code} - {t.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setRows(STANDARD_INSPECTION_TOOLS.map((t) => ({ ...t })))}
            className="rounded border border-slate-300 px-2.5 py-1 text-slate-600 hover:bg-slate-100"
          >
            重置為標準 6 項 (B/C/E/F/M/P)
          </button>
        </div>

        <div className="max-h-80 overflow-auto rounded border border-slate-200">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-slate-100">
              <tr>
                <th className="border-b p-1.5 text-center">代號</th>
                <th className="border-b p-1.5 text-left">檢驗工具名稱 (報表顯示)</th>
                <th className="border-b p-1.5 text-center">小數位數</th>
                <th className="border-b p-1.5 text-center">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t, idx) => (
                <tr key={idx}>
                  <td className="border-b p-1.5 text-center">
                    <input
                      type="text"
                      value={t.code}
                      onChange={(e) => updateRow(idx, { code: e.target.value.trim().toUpperCase() })}
                      className="w-14 rounded border px-1.5 py-1 text-center font-bold"
                    />
                  </td>
                  <td className="border-b p-1.5">
                    <input
                      type="text"
                      value={t.name}
                      onChange={(e) => updateRow(idx, { name: e.target.value })}
                      placeholder="例: Caliper 游標卡尺"
                      className="w-full rounded border px-2 py-1"
                    />
                  </td>
                  <td className="border-b p-1.5 text-center">
                    <select
                      value={t.decimals}
                      onChange={(e) => updateRow(idx, { decimals: Number(e.target.value) })}
                      className="rounded border px-2 py-1 font-semibold text-blue-700"
                    >
                      <option value={0}>0 位 (整數)</option>
                      <option value={1}>1 位 (0.0)</option>
                      <option value={2}>2 位 (0.00)</option>
                      <option value={3}>3 位 (0.000)</option>
                      <option value={4}>4 位 (0.0000)</option>
                    </select>
                  </td>
                  <td className="border-b p-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCodes((prev) => prev.filter((code) => code !== t.code));
                        setRows((prev) => prev.filter((_, i) => i !== idx));
                      }}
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

        <section className="mt-4 rounded-lg border border-blue-200 bg-blue-50/60 p-3">
          <div className="mb-2">
            <h3 className="text-xs font-bold text-slate-800">本版次報表使用的量具</h3>
            <p className="mt-1 text-[11px] text-slate-600">勾選目前品號／版次預計使用並列入報表的量具，不會改動尺寸項目的量具或量測值。</p>
          </div>
          {rows.length === 0 ? (
            <p className="text-xs text-slate-500">請先新增量具代號。</p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {rows.map((tool) => (
                <label key={tool.code} className="flex cursor-pointer items-center gap-2 rounded border border-slate-200 bg-white px-2.5 py-2 text-xs hover:border-blue-400">
                  <input
                    type="checkbox"
                    checked={selectedCodes.includes(tool.code)}
                    onChange={(event) => setSelectedCodes((prev) => event.target.checked
                      ? Array.from(new Set([...prev, tool.code]))
                      : prev.filter((code) => code !== tool.code))}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span className="font-bold">{tool.code}</span>
                  <span className="truncate text-slate-700">{tool.name}</span>
                </label>
              ))}
            </div>
          )}
        </section>

        <div className="mt-4 flex justify-between text-xs">
          <button
            type="button"
            onClick={() => setRows((prev) => {
              const used = new Set(prev.map((tool) => tool.code));
              let suffix = 1;
              while (used.has(suffix === 1 ? 'X' : `X${suffix}`)) suffix++;
              return [...prev, { code: suffix === 1 ? 'X' : `X${suffix}`, name: '自訂檢驗工具', decimals: 2 }];
            })}
            className="rounded border border-slate-300 px-3 py-1.5 font-semibold hover:bg-slate-50"
          >
            ＋ 新增工具代號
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
              onClick={async () => {
                const cleaned = rows.filter((r) => r.code.trim() !== '');
                const validCodes = new Set(cleaned.map((tool) => tool.code));
                const nextDefault = validCodes.has(defCode) ? defCode : cleaned[0]?.code ?? '';
                const nextSelected = Array.from(new Set(selectedCodes.filter((code) => validCodes.has(code))));
                setSaving(true);
                try {
                  if (await onSave(cleaned, nextDefault, nextSelected)) onClose();
                } finally {
                  setSaving(false);
                }
              }}
              className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              儲存並套用位數
            </button>
          </div>
        </div>
        </fieldset>
      </div>
    </div>
  );
}
