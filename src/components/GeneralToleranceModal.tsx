'use client';

import { useEffect, useState } from 'react';
import { GeneralToleranceDelete } from '@/components/GeneralToleranceDelete';
import type { GeneralTolerancePreset } from '@/types/fai';

interface GeneralToleranceModalProps {
  open: boolean;
  presets: GeneralTolerancePreset[];
  activePresetId: string;
  onClose: () => void;
  onSave: (nextPresets: GeneralTolerancePreset[], selectedId: string) => Promise<boolean>;
  usedBy: Record<string, string[]>;
}

export function GeneralToleranceModal({
  open,
  presets,
  activePresetId,
  onClose,
  onSave,
  usedBy,
}: GeneralToleranceModalProps) {
  const [list, setList] = useState<GeneralTolerancePreset[]>([]);
  const [editingId, setEditingId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const cloned = presets.map((p) => ({
      ...p,
      ranges: (p.ranges || []).map((r) => ({ ...r })),
    }));
    setList(cloned);
    setEditingId(activePresetId || cloned[0]?.id || '');
  }, [open, presets, activePresetId]);

  if (!open) return null;

  const current = list.find((p) => p.id === editingId) ?? list[0] ?? null;

  const updateCurrent = (patch: Partial<GeneralTolerancePreset>) => {
    if (!current) return;
    setList((prev) => prev.map((p) => (p.id === current.id ? { ...p, ...patch } : p)));
  };

  const addNewPreset = () => {
    const newId = `gt_${Date.now()}`;
    const newPreset: GeneralTolerancePreset = {
      id: newId,
      name: '自訂一般公差規則',
      mode: 'range',
      singleValue: 0.3,
      angleTol: 0.5,
      ranges: [
        { min: 0, max: 6, tol: 0.2 },
        { min: 6, max: 18, tol: 0.3 },
        { min: 18, max: 30, tol: 0.4 },
        { min: 30, max: 9999, tol: 0.5 },
      ],
    };
    setList((prev) => [...prev, newPreset]);
    setEditingId(newId);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl">
        <fieldset disabled={saving} className="min-w-0">
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <h2 className="text-base font-bold text-slate-900">⚙️ 一般公差定義設定（尺寸範圍公差）</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">✕</button>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <select
            value={current?.id || ''}
            onChange={(e) => setEditingId(e.target.value)}
            className="flex-1 rounded border border-slate-300 px-2.5 py-1.5 font-medium"
          >
            {list.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={addNewPreset}
            className="rounded border border-blue-300 bg-blue-50 px-3 py-1.5 font-semibold text-blue-700 hover:bg-blue-100"
          >
            ＋ 新增公差規則
          </button>
        </div>

        <GeneralToleranceDelete key={current?.id} current={current} usedBy={usedBy[current?.id ?? ''] ?? []} count={list.length} onDelete={() => {
          const next = list.filter((preset) => preset.id !== current?.id);
          setList(next);
          setEditingId(next[0]?.id ?? '');
        }} />
        {current && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold">規則名稱</label>
                <input
                  type="text"
                  value={current.name}
                  onChange={(e) => updateCurrent({ name: e.target.value })}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">公差模式</label>
                <select
                  value={current.mode}
                  onChange={(e) => updateCurrent({ mode: e.target.value as 'single' | 'range' })}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                >
                  <option value="range">尺寸範圍分段公差</option>
                  <option value="single">單一固定公差 (±)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">
                  {current.mode === 'single' ? '單一公差值 (±mm)' : '預設超出範圍公差 (±mm)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={current.singleValue}
                  onChange={(e) => updateCurrent({ singleValue: Number(e.target.value) || 0 })}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">未註明角度一般公差 (±°)</label>
                <input
                  type="number"
                  step="0.1"
                  value={current.angleTol ?? 0.5}
                  onChange={(e) => updateCurrent({ angleTol: Number(e.target.value) || 0 })}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            {current.mode === 'range' && (
              <div className="max-h-56 overflow-auto rounded border border-slate-200">
                <table className="w-full border-collapse text-xs">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="border-b p-1.5">起始尺寸 (&gt; mm)</th>
                      <th className="border-b p-1.5">結束尺寸 (≤ mm)</th>
                      <th className="border-b p-1.5">一般公差 (± mm)</th>
                      <th className="border-b p-1.5">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.ranges.map((r, idx) => (
                      <tr key={idx}>
                        <td className="border-b p-1 text-center">
                          <input
                            type="number"
                            step="0.1"
                            value={r.min}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              updateCurrent({
                                ranges: current.ranges.map((x, i) => (i === idx ? { ...x, min: val } : x)),
                              });
                            }}
                            className="w-24 rounded border px-1.5 py-0.5 text-center"
                          />
                        </td>
                        <td className="border-b p-1 text-center">
                          <input
                            type="number"
                            step="0.1"
                            value={r.max}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              updateCurrent({
                                ranges: current.ranges.map((x, i) => (i === idx ? { ...x, max: val } : x)),
                              });
                            }}
                            className="w-24 rounded border px-1.5 py-0.5 text-center"
                          />
                        </td>
                        <td className="border-b p-1 text-center">
                          <input
                            type="number"
                            step="0.01"
                            value={r.tol}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              updateCurrent({
                                ranges: current.ranges.map((x, i) => (i === idx ? { ...x, tol: val } : x)),
                              });
                            }}
                            className="w-24 rounded border px-1.5 py-0.5 text-center font-bold"
                          />
                        </td>
                        <td className="border-b p-1 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              updateCurrent({ ranges: current.ranges.filter((_, i) => i !== idx) })
                            }
                            className="text-rose-600 hover:underline"
                          >
                            刪除
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="bg-slate-50 p-1.5 text-right">
                  <button
                    type="button"
                    onClick={() => {
                      const lastMax = current.ranges[current.ranges.length - 1]?.max ?? 0;
                      updateCurrent({
                        ranges: [...current.ranges, { min: lastMax, max: lastMax + 50, tol: 0.5 }],
                      });
                    }}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold hover:bg-slate-100"
                  >
                    ＋ 新增區間
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2 text-xs">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">
            取消
          </button>
          <button
            type="button"
            onClick={async () => {
              setSaving(true);
              try { if (await onSave(list, current?.id || activePresetId)) onClose(); }
              finally { setSaving(false); }
            }}
            className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            儲存並套用
          </button>
        </div>
        </fieldset>
      </div>
    </div>
  );
}
