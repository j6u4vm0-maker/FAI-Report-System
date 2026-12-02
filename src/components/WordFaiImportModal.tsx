'use client';

import { useState } from 'react';
import { wordPartIdentity } from '@/lib/faiWordImport';
import type { WordFaiConfirmation, WordStandardResult } from '@/lib/faiWordImportStorage';
import { parseAndComputeSpec } from '@/lib/measurementJudgment';
import type { FaiDatabase } from '@/types/fai';

const inputClass = 'w-full rounded border border-slate-300 px-2 py-1';

export function WordFaiImportModal({ db, onClose, onCreated }: {
  db: FaiDatabase;
  onClose: () => void;
  onCreated: (result: WordStandardResult) => Promise<void>;
}) {
  const [preview, setPreview] = useState<WordFaiConfirmation>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const presets = db.settings.generalTolerancePresets;
  const preset = presets.find((entry) => entry.id === preview?.presetId) ?? presets[0] ?? null;
  const existing = db.parts.find((part) => part.id === preview?.partId);
  const drawingConflict = !!existing && !!preview && wordPartIdentity(existing.drawingNo) !== wordPartIdentity(preview.drawingNo);
  const hasAppearance = preview?.items.some((item) => item.spec.trim() === '外觀');
  const patch = (value: Partial<WordFaiConfirmation>) => setPreview((current) => current && { ...current, ...value });
  const deleteItem = (label: string) => {
    setPreview((current) => {
      if (!current) return current;
      return {
        ...current,
        items: current.items.filter((item) => item.label !== label),
        warnings: current.warnings.filter((warning) => !warning.startsWith(`原項次 ${label} `)),
      };
    });
    setMessage('');
  };

  const upload = async (file: File) => {
    setBusy(true);
    setMessage('');
    setPreview(undefined);
    try {
      const response = await fetch('/api/fai-word/import?fileName=' + encodeURIComponent(file.name), { method: 'POST', body: file });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Word 讀取失敗。');
      const part = db.parts.find((entry) => wordPartIdentity(entry.partName) === wordPartIdentity(data.partName));
      setPreview({ ...data, partId: part?.id, presetId: presets[0]?.id ?? 'gt_single_05' });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Word 讀取失敗。');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!preview || busy || drawingConflict) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/fai-word/import', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(preview),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '無法建立圖面檢驗標準。');
      await onCreated(data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '無法建立圖面檢驗標準。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="word-fai-title"
        className="max-h-[92vh] w-full max-w-3xl space-y-3 overflow-auto rounded-xl bg-white p-4 text-sm shadow-xl">
        <header className="flex items-center justify-between gap-4">
          <h2 id="word-fai-title" className="text-lg font-bold">從 Word 匯入圖面檢驗標準</h2>
          <button type="button" disabled={busy} onClick={onClose} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">關閉</button>
        </header>
        <label className="block">FAI Word 檔（.docx 或 .doc）
          <input type="file" accept=".doc,.docx" disabled={busy} className="ml-2"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void upload(file);
            }} />
        </label>
        <p className="text-xs text-slate-600">舊版 .doc 需由主機上的 Microsoft Word 讀取。</p>
        {busy && <p role="status">{preview ? '正在建立圖面檢驗標準…' : '正在讀取 Word…'}</p>}
        {message && <p role="alert" className="whitespace-pre-line rounded border border-red-200 bg-red-50 p-2 font-semibold text-red-800">{message}</p>}
        {preview && <fieldset disabled={busy} className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <label>品名<input readOnly className={inputClass} value={preview.partName} /></label>
            <label>圖號<input readOnly className={inputClass} value={preview.drawingNo} /></label>
            {presets.length > 0 && <label>一般公差
              <select className={inputClass} value={preview.presetId} onChange={(e) => patch({ presetId: e.target.value })}>
                {presets.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </select>
            </label>}
          </div>
          <div className="space-y-2 rounded border border-slate-200 p-2">
            <div className="flex items-center justify-between"><strong>模具資訊</strong>
              <button type="button" disabled={(preview.molds?.length ?? 0) >= 20} className="rounded border px-2 py-1 text-blue-700 disabled:opacity-40"
                onClick={() => patch({ molds: [...(preview.molds ?? []), { id: crypto.randomUUID(), moldNo: '', moldCave: '' }] })}>＋新增模具</button>
            </div>
            {(preview.molds ?? []).map((mold, index) => <div key={mold.id} className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-2">
              <span>模具 {index + 1}</span>
              <label>編號<input className={inputClass} maxLength={100} value={mold.moldNo}
                onChange={(e) => patch({ molds: (preview.molds ?? []).map((entry) => entry.id === mold.id ? { ...entry, moldNo: e.target.value } : entry) })} /></label>
              <label>模穴數<input className={inputClass} maxLength={100} value={mold.moldCave}
                onChange={(e) => patch({ molds: (preview.molds ?? []).map((entry) => entry.id === mold.id ? { ...entry, moldCave: e.target.value } : entry) })} /></label>
              <button type="button" aria-label={`移除模具 ${index + 1}`} className="text-red-700"
                onClick={() => patch({ molds: (preview.molds ?? []).filter((entry) => entry.id !== mold.id) })}>移除</button>
            </div>)}
          </div>
          <p className="text-xs text-slate-600">
            共 {preview.items.length + (hasAppearance ? 0 : 1)} 個標準項目。
            模穴數將保存在圖面標準。實際樣品數在報告中設定。
          </p>
          {drawingConflict
            ? <p role="alert" className="text-red-700">Word 圖號與既有的 {existing?.drawingNo} 不同，請先核對。</p>
            : <p className="text-xs text-slate-600">{existing ? '將在此品名下新增圖面版次。' : '將建立新品名及第一個圖面版次。'}</p>}
          <div className="overflow-x-auto">
            <table className="w-full table-fixed border-collapse text-left text-xs [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2">
              <colgroup><col className="w-[100px]" /><col /><col className="w-[180px]" /></colgroup>
              <thead className="bg-slate-100"><tr><th>原項次 → 系統項次</th><th>規格／刪除</th><th>量具</th></tr></thead>
              <tbody>
                {!hasAppearance && <tr><td>— → 1</td><td>外觀</td><td>E</td></tr>}
                {preview.items.map((item, index) => {
                  const change = item.change;
                  const spec = parseAndComputeSpec(item.spec, preset);
                  const previous = change && parseAndComputeSpec(change.previousSpec, preset);
                  const needsReview = !item.spec.trim() || !item.tool || spec.tolType === 'custom' || previous?.tolType === 'custom';
                  const place = item.spec.trim() === '外觀' ? 1 : preview.items.slice(0, index).filter((entry) => entry.spec.trim() !== '外觀').length + 2;
                  const update = (values: Partial<typeof item>) => {
                    let currentEcNums = preview.currentEcNums;
                    if (item.marks && values.change && values.change.symbol !== item.change?.symbol) {
                      const nums = [...new Set([values.change.symbol, ...item.marks.ecNums.filter((num) => num !== item.change?.symbol)].filter(Boolean))];
                      values.marks = { ...item.marks, ecNums: nums, revSymbol: nums.map((num) => '△' + num).join(' ') };
                      if (item.marks.isChanged && currentEcNums) currentEcNums = [...new Set([...currentEcNums, values.change.symbol].filter(Boolean))];
                    }
                    patch({ currentEcNums, items: preview.items.map((entry, at) => at === index ? { ...entry, ...values } : entry) });
                  };
                  return <tr key={item.label}>
                    <td>
                      <span className="whitespace-nowrap">{item.label} → <span className={item.isKey ? 'inline-block border border-slate-900 px-1' : ''}>{place}</span></span>
                      {(item.sourceCount ?? 1) > 1 && <p className="mt-1 text-slate-600">已合併 {item.sourceCount} 組續列</p>}
                      {item.spec.trim() !== '外觀' && <label className="mt-1 flex items-center gap-1">
                        <input type="checkbox" checked={item.isKey === true} onChange={(e) => update({ isKey: e.target.checked })}
                          aria-label={`原項次 ${item.label} 重點尺寸`} />重點尺寸
                      </label>}
                    </td>
                    <td>
                      {change && <label className="mb-1 block">設變前
                        <input className={inputClass} value={change.previousSpec} onChange={(e) => update({ change: { ...change, previousSpec: e.target.value } })} />
                      </label>}
                      <div className="flex items-end gap-2">
                        <label className="block min-w-0 flex-1">{change && '設變後'}
                          <input aria-label={`原項次 ${item.label} ${change ? '設變後' : '規格'}`} className={inputClass} value={item.spec}
                            onChange={(e) => update({ spec: e.target.value })} />
                        </label>
                        <button type="button" onClick={() => deleteItem(item.label)}
                          aria-label={`刪除原項次 ${item.label}`}
                          className="shrink-0 rounded border border-red-200 px-2 py-1 text-red-700 hover:bg-red-50">刪除</button>
                      </div>
                      {change && <label className="mt-1 flex items-center gap-1">設變符號 △
                        <input aria-label={`原項次 ${item.label} 設變符號編號`} className="w-20 rounded border border-slate-300 px-2 py-1"
                          value={change.symbol} inputMode="numeric" maxLength={3}
                          onChange={(e) => update({ change: { ...change, symbol: e.target.value.replace(/\D/g, '') } })} />
                      </label>}
                      {change?.note && <p className="text-slate-600">Word 註記 {change.note}</p>}
                      {item.marks?.revSymbol && <p className="text-slate-600">設變符號 {item.marks.revSymbol}（{item.marks.isChanged ? '本次' : '歷史'}）</p>}
                      {!change && item.originalSpec !== item.spec && <span className="text-slate-600">原規格 {item.originalSpec.replace(/\[Image\]/g, '〔圖片〕')}</span>}
                      {needsReview && <p className="text-amber-800">請確認規格或量具</p>}
                    </td>
                    <td><select aria-label={`原項次 ${item.label} 量具`} className={inputClass} value={item.tool} onChange={(e) => update({ tool: e.target.value })}>
                      {!db.settings.tools.some((tool) => tool.code === item.tool) && <option value={item.tool}>{item.tool || '未選量具'}（待確認）</option>}
                      {db.settings.tools.map((tool) => <option key={tool.code} value={tool.code}>{tool.code} {tool.name}</option>)}
                    </select></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          <ul className="space-y-1 text-xs text-amber-800">
            {preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
          <footer className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600">建立後可上傳工程圖並定位球標。</span>
            <button type="button" onClick={() => void confirm()} disabled={drawingConflict || !preview.items.length}
              className="rounded bg-blue-700 px-3 py-1.5 font-semibold text-white disabled:opacity-40">建立圖面檢驗標準</button>
          </footer>
        </fieldset>}
      </section>
    </div>
  );
}
