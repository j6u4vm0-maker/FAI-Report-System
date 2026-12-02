'use client';

import { useEffect, useState } from 'react';
import type { FaiHistoryEntry, MeasurementReport, ReportSummary } from '@/types/fai';
import { moldsForRevision } from '@/lib/reportRecords';

interface Props {
  report: MeasurementReport;
  summaries: ReportSummary[];
  onSave: (entries: FaiHistoryEntry[], notes: string, deletedIds: string[]) => Promise<boolean>;
  onClose: () => void;
}

const blank = (): FaiHistoryEntry => ({ id: crypto.randomUUID(), faiNo: '', date: '', content: '', fileName: '', projectNo: '', inspector: '', confirmer: '', sampleSign: '' });
const fields: Array<[keyof Omit<FaiHistoryEntry, 'id'>, string]> = [
  ['faiNo', 'FAI NO. 案號 / Date 日期'], ['content', 'Content 內容'], ['fileName', 'File Name 檔名名稱'], ['projectNo', 'Project No. 專案代號'],
  ['inspector', 'Inspection 檢驗者'], ['confirmer', 'Confirm 確認者'], ['sampleSign', 'Sample sign 樣品簽收'],
];

export function ReportHistoryEditor({ report, summaries, onSave, onClose }: Props) {
  const [entries, setEntries] = useState<FaiHistoryEntry[]>([]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const editable = report.status === 'draft' && !report.standardMissing;

  useEffect(() => {
    const saved = report.snapshot.history;
    const deleted = report.snapshot.historyDeletedIds ?? [];
    const deletedSet = new Set(deleted);
    const visibleSaved = (saved ?? []).filter((entry) => !deletedSet.has(entry.id));
    const existingIds = new Set(visibleSaved.map((entry) => entry.id));
    const generated = summaries.filter((item) => item.partId === report.partId && !item.standardMissing)
      .filter((item) => !deletedSet.has(item.id))
      .map((item): FaiHistoryEntry => {
        const date = new Date(item.createdAt).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });
        const fileLabel = `FAI報告_${report.snapshot.part.partNo || item.partName}_${item.revisionCode}_${item.name}.docx`;
        return { id: item.id, faiNo: item.id === report.id ? (report.measurements.batches.find((batch) => batch.batchNo)?.batchNo ?? item.name) : item.name,
          date: item.id === report.id ? (report.measurements.batches.find((batch) => batch.date)?.date ?? date) : date,
          content: item.name, fileName: fileLabel, projectNo: '', inspector: '', confirmer: '', sampleSign: '' };
      });
    const generatedById = new Map(generated.map((entry) => [entry.id, entry]));
    const merged = [...visibleSaved.map((entry) => ({ ...generatedById.get(entry.id), ...entry })),
      ...generated.filter((entry) => !existingIds.has(entry.id))];
    if (!merged.length && saved === undefined) merged.push(blank());
    setEntries(merged);
    setDeletedIds(deleted);
    setNotes(report.snapshot.historyNotes ?? '');
    setDirty(false);
  }, [report.id, report.snapshot.history, report.snapshot.historyDeletedIds, report.snapshot.historyNotes, report.snapshot.molds, report.snapshot.revision, report.partId, report.measurements, report.status, summaries]);

  const change = (id: string, key: keyof Omit<FaiHistoryEntry, 'id'>, value: string) => {
    setDirty(true);
    setEntries((old) => old.map((entry) => entry.id === id ? { ...entry, [key]: value } : entry));
  };

  const copyPrevStaff = (index: number): void => {
    const prev = entries[index - 1];
    const target = entries[index];
    if (!prev || !target) return;
    setDirty(true);
    setEntries((old) => old.map((entry, idx) => idx === index ? {
      ...entry,
      inspector: prev.inspector,
      confirmer: prev.confirmer,
      sampleSign: prev.sampleSign,
    } : entry));
  };

  const close = (): void => {
    if (saving) return;
    if (dirty && !window.confirm('There are unsaved history changes. Close without saving? / 履歷內容尚未儲存，確定要關閉嗎？')) return;
    onClose();
  };

  const addEntry = (): void => {
    const entry = blank();
    setDirty(true);
    setEntries((old) => [...old, entry]);
  };

  const deleteEntry = (id: string): void => {
    if (!window.confirm('Delete this history entry? / 確定刪除這筆履歷？')) return;
    setDirty(true);
    setDeletedIds((ids) => ids.includes(id) ? ids : [...ids, id]);
    setEntries((old) => old.filter((entry) => entry.id !== id));
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6">
    <section role="dialog" aria-modal="true" aria-labelledby="report-history-title" className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-slate-300 bg-white text-xs shadow-2xl">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <h2 id="report-history-title" className="font-bold text-slate-900">FAI Curriculum Vitae（FAI 履歷／依品名彙整）</h2>
          <div className="mt-1 text-slate-600">{report.snapshot.part.partNo || report.snapshot.part.partName} · {report.name}</div>
        </div>
        <button type="button" disabled={saving} onClick={close} className="rounded border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">關閉 / Close</button>
      </header>
      <div className="overflow-auto p-4">
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          {editable && <>
            <button type="button" className="rounded border px-2.5 py-1.5" onClick={addEntry}>新增履歷列 / Add Entry</button>
            <button type="button" disabled={saving} className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
              onClick={async () => { setSaving(true); try { if (await onSave(entries, notes, deletedIds)) { setDirty(false); onClose(); } } finally { setSaving(false); } }}>{saving ? '儲存中… / Saving…' : '儲存履歷 / Save History'}</button>
          </>}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <strong>本版次模具：</strong>
          {moldsForRevision(report.snapshot.revision).length
            ? moldsForRevision(report.snapshot.revision).map((mold, index) => <span key={mold.id} className="rounded bg-slate-100 px-2 py-1">{mold.moldNo || `模具 ${index + 1}`} · {mold.moldCave || '未設定'} 穴</span>)
            : <span className="text-slate-500">未設定</span>}
          <span className="text-xs text-slate-500">模具資料請至圖面標準管理。</span>
        </div>
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="min-w-[1180px] border-collapse text-left">
            <thead><tr>{fields.map(([, label]) => <th key={label} className="border bg-slate-100 p-2">{label}</th>)}
              <th className="border bg-slate-100 p-2">操作 / Actions</th>
            </tr></thead>
            <tbody>{entries.map((entry, index) => (
              <tr key={entry.id}>{fields.map(([key, label]) => <td key={key} className="border p-1.5">
                <input aria-label={label} readOnly={!editable} value={entry[key]} onChange={(event) => change(entry.id, key, event.target.value)}
                  className={`w-full min-w-28 rounded border px-2 py-1.5 ${editable ? 'border-slate-300 bg-white focus:border-blue-500 focus:outline-none' : 'border-transparent bg-transparent'}`} />
              </td>)}<td className="whitespace-nowrap border p-1.5">
                {editable && <div className="flex gap-1.5">
                  {index > 0 && (
                    <button type="button" onClick={() => copyPrevStaff(index)} title="複製上一列檢驗者、確認者與樣品簽收"
                      className="rounded border border-blue-300 bg-blue-50 px-2 py-1 text-blue-700 hover:bg-blue-100">
                      沿用上列人員
                    </button>
                  )}
                  <button type="button" onClick={() => deleteEntry(entry.id)} className="rounded border border-red-300 px-2 py-1 text-red-700">刪除 / Delete</button>
                </div>}
              </td></tr>
            ))}</tbody>
          </table>
        </div>
        {entries.length === 0 && <p className="mt-2 text-slate-500">目前沒有履歷資料 / No history entries yet.</p>}
        <label className="mt-3 block font-semibold">Report history and notes / 報告履歷與備註
          <textarea disabled={!editable} maxLength={5000} rows={5} value={notes} onChange={(event) => { setDirty(true); setNotes(event.target.value); }}
            className="mt-1 w-full rounded border border-slate-300 p-2 font-normal disabled:bg-slate-50" />
        </label>
        {!editable && <div className="mt-2 text-slate-500">This report is locked; history is read-only. / 此報告已固定保存，履歷僅供查看。</div>}
      </div>
    </section>
  </div>;
}
