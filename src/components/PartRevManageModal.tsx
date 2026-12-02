'use client';

import { useEffect, useState } from 'react';
import type { Part } from '@/types/fai';

export interface RevisionPatchInput {
  id: string;
  revCode: string;
  revDate: string;
}

interface PartRevManageModalProps {
  open: boolean;
  currentPart: Part | null;
  totalPartsCount: number;
  onClose: () => void;
  onSave: (
    partPatch: { partName: string; drawingNo: string },
    revPatches: RevisionPatchInput[]
  ) => Promise<boolean>;
  onDeleteRev: (revId: string, revCode: string) => Promise<boolean>;
  onDeletePart: () => Promise<boolean>;
  onToast: (msg: string) => void;
}

export function PartRevManageModal({
  open,
  currentPart,
  totalPartsCount,
  onClose,
  onSave,
  onDeleteRev,
  onDeletePart,
  onToast,
}: PartRevManageModalProps) {
  const [partName, setPartName] = useState<string>('');
  const [drawingNo, setDrawingNo] = useState<string>('');
  const [revRows, setRevRows] = useState<RevisionPatchInput[]>([]);
  const [confirmDeletePart, setConfirmDeletePart] = useState<boolean>(false);
  const [confirmDeleteRevId, setConfirmDeleteRevId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !currentPart) return;
    setPartName(currentPart.partName || currentPart.partNo);
    setDrawingNo(currentPart.drawingNo || '');
    setRevRows(
      currentPart.revisions.map((r) => ({
        id: r.id,
        revCode: r.revCode,
        revDate: r.revDate || '',
      }))
    );
    setConfirmDeletePart(false);
    setConfirmDeleteRevId(null);
  }, [open, currentPart]);

  if (!open || !currentPart) return null;

  const canDeleteRev = currentPart.revisions.length > 1;
  const canDeletePart = totalPartsCount > 1;

  const run = async (action: () => Promise<boolean>): Promise<boolean> => {
    setSaving(true);
    try { return await action(); }
    finally { setSaving(false); }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partName.trim()) {
      onToast('⚠️ 品名為必填欄位，不可空白');
      return;
    }
    if (revRows.some((r) => !r.revCode.trim())) {
      onToast('⚠️ 版次名稱不可空白');
      return;
    }
    if (await run(() => onSave({ partName: partName.trim(), drawingNo: drawingNo.trim() }, revRows))) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <form
        onSubmit={handleSave}
        className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl"
      >
        <fieldset disabled={saving} className="min-w-0">
        <div className="mb-4 flex items-center justify-between border-b pb-2.5">
          <h2 className="text-base font-bold text-slate-900">⚙️ 品名、圖號與版本版次管理</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            ✕
          </button>
        </div>

        <div className="max-h-[72vh] space-y-5 overflow-auto pr-1 text-xs">
          {/* 區塊 1：品名與圖號設定 */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-bold text-slate-800">📦 當前品名與圖號設定</h3>
              {!confirmDeletePart ? (
                <button
                  type="button"
                  disabled={!canDeletePart}
                  onClick={() => setConfirmDeletePart(true)}
                  className="rounded border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                  title={canDeletePart ? '刪除此品名與所有版次' : '系統至少需保留一筆品名'}
                >
                  🗑️ 刪除此品名
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-rose-600">確定移除此品名與所有版次？已保存的報告會保留。</span>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await run(onDeletePart)) onClose();
                    }}
                    className="rounded bg-rose-600 px-2.5 py-1 font-bold text-white hover:bg-rose-700"
                  >
                    確定刪除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePart(false)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-600"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">品名 *</label>
                <input
                  type="text"
                  required
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  placeholder="例如：RNY5-5"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">圖號</label>
                <input
                  type="text"
                  value={drawingNo}
                  onChange={(e) => setDrawingNo(e.target.value)}
                  placeholder="例如：KA-951143-C"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
            </div>
          </div>

          {/* 區塊 2：版本版次列表 */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-bold text-slate-800">
                🗂️ 版本版次管理（共 {revRows.length} 個版次）
              </h3>
              {!canDeleteRev && (
                <span className="text-[11px] text-slate-400">
                  ※ 僅剩 1 個版次時不可刪除版次
                </span>
              )}
            </div>

            <table className="w-full border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="border p-2 text-left">版次名稱 *</th>
                  <th className="border p-2 text-left">版次日期 (YYYY/MM/DD)</th>
                  <th className="w-36 border p-2 text-center">操作</th>
                </tr>
              </thead>
              <tbody>
                {revRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="border p-1.5">
                      <input
                        type="text"
                        required
                        value={row.revCode}
                        onChange={(e) =>
                          setRevRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, revCode: e.target.value } : r
                            )
                          )
                        }
                        placeholder="例: Ver.1"
                        className="w-full rounded border border-slate-300 px-2 py-1 font-medium"
                      />
                    </td>
                    <td className="border p-1.5">
                      <input
                        type="text"
                        value={row.revDate}
                        onChange={(e) =>
                          setRevRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, revDate: e.target.value } : r
                            )
                          )
                        }
                        placeholder="例: 2026/11/19"
                        className="w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </td>
                    <td className="border p-1.5 text-center">
                      {confirmDeleteRevId === row.id ? (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              if (await run(() => onDeleteRev(row.id, row.revCode))) setConfirmDeleteRevId(null);
                            }}
                            className="rounded bg-rose-600 px-2 py-1 font-bold text-white hover:bg-rose-700"
                          >
                            確認刪除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRevId(null)}
                            className="rounded border border-slate-300 px-1.5 py-1 text-slate-600"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!canDeleteRev}
                          onClick={() => setConfirmDeleteRevId(row.id)}
                          className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-600 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          🗑️ 刪除版次
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t pt-3 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-3.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            className="rounded bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-700"
          >
            儲存修改
          </button>
        </div>
        </fieldset>
      </form>
    </div>
  );
}
