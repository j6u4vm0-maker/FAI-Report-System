'use client';

import { useState } from 'react';
import { uploadDrawingFile } from '@/lib/apiClient';
import { PPAP_ENABLED } from '@/lib/features';
import type { GeneralTolerancePreset, Part } from '@/types/fai';

interface NewPartModalProps {
  open: boolean;
  presets: GeneralTolerancePreset[];
  parts: Part[];
  currentPartId?: string;
  onClose: () => void;
  onCreate: (input: {
    partName: string;
    drawingNo: string;
    generalTolPresetId: string;
    drawingUrl: string;
  }, mode: 'fai' | 'ppap') => Promise<boolean>;
  onOpenPpap: (partId: string) => void;
  onToast: (msg: string) => void;
}

export function NewPartModal({
  open,
  presets,
  parts,
  currentPartId,
  onClose,
  onCreate,
  onOpenPpap,
  onToast,
}: NewPartModalProps) {
  const [partName, setPartName] = useState<string>('');
  const [drawingNo, setDrawingNo] = useState<string>('');
  const [presetId, setPresetId] = useState<string>(presets[0]?.id || 'gt_single_05');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [mode, setMode] = useState<'fai' | 'ppap'>('fai');
  const [ppapPartId, setPpapPartId] = useState<string>('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'ppap' && ppapPartId) {
      onClose();
      onOpenPpap(ppapPartId);
      return;
    }
    if (!partName.trim()) {
      onToast('⚠️ 請輸入品名');
      return;
    }
    const existingPart = parts.find((part) => part.partName.trim().toLocaleUpperCase() === partName.trim().toLocaleUpperCase());
    if (existingPart) {
      if (mode === 'ppap') { onClose(); onOpenPpap(existingPart.id); }
      else onToast('⚠️ 此品名已存在，請選擇既有品名。');
      return;
    }
    setSubmitting(true);
    try {
      let drawingUrl = '';
      if (mode === 'fai' && file) {
        onToast('⏳ 正在上傳與轉換圖面...');
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('讀取檔案失敗'));
          reader.readAsDataURL(file);
        });
        const uploaded = await uploadDrawingFile(file.name, dataBase64);
        drawingUrl = uploaded.drawingUrl || '';
      }
      const created = await onCreate({
        partName: partName.trim(),
        drawingNo: drawingNo.trim() || partName.trim(),
        generalTolPresetId: presetId,
        drawingUrl,
      }, mode);
      if (!created) return;
      setPartName('');
      setDrawingNo('');
      setFile(null);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '建立品名失敗';
      onToast(`❌ ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
      >
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <h2 className="text-base font-bold text-slate-900">＋ 新增品名與工程圖面</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>

        <div className="space-y-3 text-xs">
          {PPAP_ENABLED && <div className="grid grid-cols-2 gap-2" role="group" aria-label="圖面類型">
            <button type="button" onClick={() => setMode('fai')} className={`rounded border px-3 py-2 font-bold ${mode === 'fai' ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-300'}`}>一般圖面 / FAI</button>
            <button type="button" onClick={() => { setMode('ppap'); setPpapPartId(currentPartId ?? ''); }} className={`rounded border px-3 py-2 font-bold ${mode === 'ppap' ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-300'}`}>客供圖 / PPAP</button>
          </div>}
          {mode === 'ppap' && <div><label className="mb-1 block font-semibold">品名</label><select value={ppapPartId} onChange={(e) => setPpapPartId(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5"><option value="">＋ 建立新品名</option>{parts.map((part) => <option key={part.id} value={part.id}>{part.partName}（{part.drawingNo}）</option>)}</select><p className="mt-1 text-slate-500">選既有品名即可進入 PPAP；客供圖會在 PPAP 模式另行上傳。</p></div>}
          {(mode === 'fai' || !ppapPartId) && <>
          <div>
            <label className="mb-1 block font-semibold">品名 *</label>
            <input
              type="text"
              required
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
              placeholder="例如：RNY5-5 或 E1508-L"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">圖號</label>
            <input
              type="text"
              value={drawingNo}
              onChange={(e) => setDrawingNo(e.target.value)}
              placeholder="例如：KA-95425-C"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          {mode === 'fai' && <div>
            <label className="mb-1 block font-semibold">預設一般公差規則</label>
            <select
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>}
          {mode === 'fai' && <div>
            <label className="mb-1 block font-semibold">上傳工程圖面 (PDF / PNG / JPG)</label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full rounded border border-slate-300 px-2 py-1"
            />
          </div>}
          </>}
        </div>

        <div className="mt-5 flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-3 py-1.5 font-semibold"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? '處理中...' : mode === 'ppap' ? ppapPartId ? '進入 PPAP 編輯' : '建立品名並進入 PPAP' : '建立品名'}
          </button>
        </div>
      </form>
    </div>
  );
}
