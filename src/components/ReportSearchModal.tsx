'use client';

import { useEffect, useState } from 'react';
import { reportRequest, requestReport } from '@/lib/reportClient';
import type { ReportCopyMode, ReportCopyPreview } from '@/lib/reportCopy';
import type { MeasurementReport, ReportSummary } from '@/types/fai';

interface Props {
  canCreate: boolean;
  createContext: string;
  onCreate: (name: string) => Promise<boolean>;
  onClose: () => void;
  onOpen: (report: ReportSummary) => void;
  onCreated: (report: MeasurementReport) => void;
}

export function ReportSearchModal({ canCreate, createContext, onCreate, onClose, onOpen, onCreated }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ReportSummary[]>([]);
  const [selected, setSelected] = useState<ReportSummary>();
  const [preview, setPreview] = useState<ReportCopyPreview>();
  const [mode, setMode] = useState<ReportCopyMode>('blank');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      void requestReport<ReportSummary[]>('?q=' + encodeURIComponent(query), { signal: controller.signal })
        .then((entries) => { if (!controller.signal.aborted) { setResults(entries); setSearchError(''); } })
        .catch((caught: unknown) => { if (!controller.signal.aborted) setSearchError(caught instanceof Error ? caught.message : '搜尋失敗'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setPreview(undefined);
    setPreviewLoading(true);
    setError('');
    void requestReport<ReportCopyPreview>('/copy?sourceId=' + encodeURIComponent(selected.id), { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setPreview(result); })
      .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : '讀取來源報告失敗'); })
      .finally(() => { if (!controller.signal.aborted) setPreviewLoading(false); });
    return () => controller.abort();
  }, [selected, reload]);

  const createCopy = async (): Promise<void> => {
    if (!preview || saving || !name.trim()) return;
    setSaving(true);
    setError('');
    try {
      const report = await requestReport<MeasurementReport>('/copy', reportRequest('POST', {
        sourceId: preview.source.id, sourceVersion: preview.source.version,
        standardToken: preview.standardToken, mode, name,
      }));
      onCreated(report);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '建立報告失敗');
    } finally { setSaving(false); }
  };

  const createNewReport = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canCreate || saving || !createName.trim()) return;
    setSaving(true);
    setCreateError('');
    try {
      if (await onCreate(createName.trim())) onClose();
      else setCreateError('報告建立失敗，請確認標準狀態後再試一次。');
    } finally { setSaving(false); }
  };

  const deleteSelected = async (): Promise<void> => {
    if (!checkedIds.length || saving) return;
    setSaving(true);
    setError('');
    try {
      await requestReport('', reportRequest('DELETE', { ids: checkedIds }));
      setCheckedIds([]);
      setConfirmBulkDelete(false);
      setSelected(undefined);
      setReload((value) => value + 1);
      // Refresh the visible search results immediately.
      const entries = await requestReport<ReportSummary[]>('?q=' + encodeURIComponent(query));
      setResults(entries);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '批次刪除失敗');
    } finally { setSaving(false); }
  };

  const visibleIds = results.map((report) => report.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <section role="dialog" aria-modal="true" aria-label="報告管理" className="max-h-[90vh] w-full max-w-4xl overflow-auto rounded-xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <div><h2 className="font-bold">報告管理</h2><p className="mt-1 text-xs text-slate-600">新增本版報告，或搜尋既有報告來開啟、複製。</p></div>
          <button type="button" disabled={saving} onClick={onClose} className="rounded border px-3 py-1">關閉</button>
        </div>
        <div className="mb-3 rounded border border-blue-200 bg-blue-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="font-semibold text-slate-900">新增目前版次的報告</p><p className="text-xs text-slate-600">{createContext || '尚未選擇品名與版次'}</p></div>
            {!showCreate && <button type="button" disabled={!canCreate || saving} onClick={() => setShowCreate(true)} className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white disabled:opacity-40">＋ 新增報告</button>}
          </div>
          {!canCreate && <p className="mt-2 text-xs text-slate-600">請先選擇已完成圖面檢驗標準的版次。</p>}
          {showCreate && canCreate && <form onSubmit={(event) => void createNewReport(event)} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="min-w-48 flex-1 text-xs">報告名稱
              <input autoFocus required maxLength={100} disabled={saving} value={createName} onChange={(event) => setCreateName(event.target.value)} className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-sm" />
            </label>
            <button type="submit" disabled={saving || !createName.trim()} className="rounded bg-blue-600 px-3 py-1.5 font-semibold text-white disabled:opacity-40">{saving ? '建立中…' : '建立並開始填寫'}</button>
            <button type="button" disabled={saving} onClick={() => { setShowCreate(false); setCreateError(''); }} className="rounded border bg-white px-3 py-1.5">取消</button>
            {createError && <p role="alert" className="w-full text-xs text-red-700">{createError}</p>}
          </form>}
        </div>
        <label className="mb-3 block text-sm">搜尋所有報告
          <input autoFocus disabled={saving} maxLength={200} value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="品名、圖號、報告名稱、版次或批號" className="mt-1 block w-full rounded border px-3 py-2" />
        </label>
        {searchError && <p role="alert" className="text-sm text-red-700">{searchError}</p>}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="flex items-center gap-1.5"><input type="checkbox" disabled={saving || !visibleIds.length}
            checked={visibleIds.length > 0 && visibleIds.every((id) => checkedIds.includes(id))}
            onChange={(event) => setCheckedIds(event.target.checked ? [...new Set([...checkedIds, ...visibleIds])] : checkedIds.filter((id) => !visibleIds.includes(id)))} />
            全選目前搜尋結果</label>
          <button type="button" disabled={saving || !checkedIds.length} onClick={() => setConfirmBulkDelete(true)}
            className="rounded border border-red-300 px-2.5 py-1 font-semibold text-red-700 disabled:opacity-40">刪除已選 {checkedIds.length ? `(${checkedIds.length})` : ''}</button>
        </div>
        {confirmBulkDelete && <div role="alertdialog" aria-label="批次刪除報告確認" className="mb-2 flex flex-wrap items-center gap-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-900">
          <span>確定永久刪除已選的 {checkedIds.length} 份報告？量測資料也會一併刪除，且無法復原。</span>
          <button type="button" disabled={saving} onClick={() => void deleteSelected()} className="rounded bg-red-700 px-2.5 py-1 font-semibold text-white disabled:opacity-40">{saving ? '刪除中…' : '確認批次刪除'}</button>
          <button type="button" disabled={saving} onClick={() => setConfirmBulkDelete(false)} className="rounded border bg-white px-2.5 py-1">取消</button>
        </div>}
        {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
        <div className="max-h-56 overflow-auto rounded border">
          {loading ? <p className="p-3 text-sm">搜尋中…</p> : results.length === 0 ? <p className="p-3 text-sm">找不到符合的報告。</p> : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-100"><tr>
                <th className="p-2">選取</th><th className="p-2">品名／版次</th><th className="p-2">報告名稱／建立時間</th><th className="p-2">狀態</th><th className="p-2">操作</th>
              </tr></thead>
              <tbody>{results.map((report) => (
                <tr key={report.id} data-report-id={report.id} className={selected?.id === report.id ? 'bg-blue-50' : 'border-t'}>
                  <td className="p-2"><input aria-label={`選取報告 ${report.name}`} type="checkbox" disabled={saving} checked={checkedIds.includes(report.id)}
                    onChange={(event) => setCheckedIds((ids) => event.target.checked ? [...ids, report.id] : ids.filter((id) => id !== report.id))} /></td>
                  <td className="p-2">{report.partName}<br />{report.revisionCode}</td>
                  <td className="p-2">{report.name}<br />{new Date(report.createdAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}</td>
                  <td className="p-2">{report.status === 'draft' ? '填寫中' : report.status === 'completed' ? '已完成' : '保留'}{report.standardMissing && <p>原版次已移除</p>}</td>
                  <td className="space-x-2 whitespace-nowrap p-2">
                    <button type="button" disabled={saving} onClick={() => onOpen(report)} className="rounded border px-2 py-1">開啟</button>
                    <button type="button" disabled={saving} onClick={() => {
                      setSelected(report); setPreview(undefined); setReload((value) => value + 1);
                      setName((report.name.slice(0, 90) || '報告') + '－新報告');
                    }} className="rounded bg-blue-600 px-2 py-1 text-white">複製為新報告</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
        {selected && (
          <form aria-label="從舊報告建立新報告" className="mt-4 space-y-3 rounded border p-3 text-sm" onSubmit={(event) => { event.preventDefault(); void createCopy(); }}>
            <p className="font-semibold">來源報告 · {selected.partName} · {selected.revisionCode} · {selected.name}</p>
            {previewLoading && <p>正在比對目前同版次的標準…</p>}
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <button type="button" disabled={saving || previewLoading} onClick={() => setReload((value) => value + 1)} className="rounded border px-2 py-1">重新載入標準差異</button>
            {preview && preview.source.id === selected.id && (
              <>
                <p>來源批號 · {preview.batches.map((batch) => batch.batchNo).filter(Boolean).join('、') || '尚未填寫'}</p>
                <div className="rounded bg-amber-50 p-2">
                  {preview.differences.length ? <><p className="font-semibold">新報告將使用目前同版次已完成的標準，請確認以下差異。</p>
                    <ul className="list-inside list-disc">{preview.differences.map((difference, index) => <li key={index}>{difference}</li>)}</ul></>
                    : <p>與目前同版次已完成的標準相同。</p>}
                </div>
                <label className="block">新報告名稱
                  <input required maxLength={100} disabled={saving} value={name} onChange={(event) => setName(event.target.value)} className="ml-2 rounded border px-2 py-1" />
                </label>
                <label className="block"><input type="radio" name="copyMode" value="blank" disabled={saving} checked={mode === 'blank'} onChange={() => setMode('blank')} /> 清空量測建立新報告
                  <span className="ml-2 text-xs text-slate-600">批號、日期與量測值清空，保留樣品數及儀器編號。</span></label>
                <label className="block"><input type="radio" name="copyMode" value="retain" disabled={saving} checked={mode === 'retain'} onChange={() => setMode('retain')} /> 保留量測另建副本
                  <span className="ml-2 text-xs text-slate-600">沿用批號、日期、樣品數、儀器編號與量測值，建立後請確認內容。</span></label>
                <button type="submit" disabled={saving || !name.trim()} className="rounded bg-blue-600 px-3 py-2 font-semibold text-white disabled:opacity-40">{saving ? '建立中…' : '確認建立新報告'}</button>
              </>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
