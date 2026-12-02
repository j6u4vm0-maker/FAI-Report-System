'use client';

import { useEffect, useState } from 'react';
import type { ResumePreview } from '@/lib/reportClient';
import type { MeasurementReport } from '@/types/fai';

interface ReportLifecycleProps {
  report: MeasurementReport;
  busy: boolean;
  error: string;
  compact?: boolean;
  completeTrigger?: number;
  reopenTrigger?: number;
  onRefresh: () => Promise<void>;
  onPreview: () => Promise<ResumePreview>;
  onAction: (action: 'complete' | 'resume' | 'confirm' | 'reopen', itemIds?: string[], preview?: ResumePreview) => Promise<boolean>;
}

export function ReportLifecycle({
  report,
  busy,
  error,
  compact = false,
  completeTrigger = 0,
  reopenTrigger = 0,
  onRefresh,
  onPreview,
  onAction,
}: ReportLifecycleProps) {
  const [preview, setPreview] = useState<ResumePreview>();
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [confirmReopen, setConfirmReopen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

  useEffect(() => {
    if (completeTrigger > 0 && report.status === 'draft' && !report.standardMissing) {
      setConfirmComplete(true);
    }
  }, [completeTrigger, report.status, report.standardMissing]);

  useEffect(() => {
    if (reopenTrigger > 0 && report.status === 'completed' && !report.standardMissing) {
      setConfirmReopen(true);
    }
  }, [reopenTrigger, report.status, report.standardMissing]);

  const sync = report.snapshot.syncState;
  const pending = report.snapshot.revision.items.filter((item) => sync?.pendingItemIds.includes(item.id));
  const oldItems = new Map(report.snapshot.revision.items.map((item) => [item.id, item]));
  const nextItems = new Map(preview?.snapshot.revision.items.map((item) => [item.id, item]) ?? []);
  const diff = preview?.snapshot.revision.items.filter((item) => JSON.stringify(oldItems.get(item.id)) !== JSON.stringify(item)) ?? [];
  const removed = report.snapshot.revision.items.filter((item) => preview && !nextItems.has(item.id));
  const buttonClass = 'rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold disabled:opacity-40';

  const showPreview = async (): Promise<void> => {
    setPreviewLoading(true);
    setPreviewError('');
    try { setPreview(await onPreview()); }
    catch (caught) { setPreviewError(caught instanceof Error ? caught.message : '無法讀取標準差異'); }
    finally { setPreviewLoading(false); }
  };

  const hasPendingSync = report.status === 'draft' && !report.standardMissing && Boolean(sync) && pending.length > 0;
  const hasRemovedItems = Boolean(sync?.removedItems.length);
  const hasResumeCard = Boolean(preview && report.status === 'archived' && !report.standardMissing);
  const hasConfirmCard = Boolean((confirmComplete && report.status === 'draft' && !report.standardMissing)
    || (confirmReopen && report.status === 'completed' && !report.standardMissing));
  const hasAlerts = Boolean(error || previewError || hasPendingSync || hasRemovedItems || hasResumeCard || hasConfirmCard || (compact && report.standardMissing));

  if (compact && !hasAlerts) return null;

  return (
    <section className="shrink-0 space-y-1.5 border-b border-slate-200 bg-white px-3 py-1.5 text-xs">
      {!compact && (
        <div className="flex flex-wrap items-center gap-2">
          <strong>報告狀態：{report.status === 'draft' && !report.standardMissing ? '填寫中' : report.status === 'completed' ? '已完成' : '保留'}</strong>
          <button type="button" disabled={busy} className={buttonClass} onClick={() => void onRefresh()}>檢查同步更新</button>
          {!report.standardMissing && report.status === 'draft' && <button type="button" disabled={busy} className={buttonClass} onClick={() => setConfirmComplete(true)}>完成報告</button>}
          {!report.standardMissing && report.status === 'completed' && <button type="button" disabled={busy} className={buttonClass} onClick={() => setConfirmReopen(true)}>重新開啟編輯</button>}
          {!report.standardMissing && report.status === 'archived' && <button type="button" disabled={busy || previewLoading} className={buttonClass} onClick={() => void showPreview()}>{previewLoading ? '讀取差異中…' : '繼續填寫'}</button>}
          {report.status === 'draft' && !report.standardMissing && sync && pending.length === 0 && (
            <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
              ✓ 標準已同步 {new Date(sync.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}
            </span>
          )}
          {report.status === 'completed' && <span className="text-slate-600">依完成時的標準與量測結果保存，可查看及匯出。</span>}
          {!report.standardMissing && report.status === 'archived' && <span className="text-slate-600">確認標準差異後，可保留原量測值繼續填寫。</span>}
          {report.standardMissing && <span className="text-amber-800">原版次已移除，報告可查看及匯出。</span>}
        </div>
      )}
      {compact && report.standardMissing && (
        <div className="text-amber-800">原版次已移除，報告可查看及匯出。</div>
      )}
      {(error || previewError) && <div role="alert" className="text-red-700">{error || previewError}</div>}
      {hasPendingSync && sync && (
        <div className="space-y-1 rounded border border-amber-300 bg-amber-50 p-2 text-amber-950">
          <div>標準已同步更新 · {new Date(sync.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}</div>
          <ul className="space-y-1">
            {pending.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2">
                <span>第 {item.no} 項 · {item.spec} · {item.tool} · 請確認是否需要重新量測</span>
                <button type="button" disabled={busy} className={buttonClass} onClick={() => void onAction('confirm', [item.id])}>確認第 {item.no} 項</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!sync?.removedItems.length && (
        <details>
          <summary className="cursor-pointer font-semibold text-slate-700">移除項次紀錄（{sync.removedItems.length} 項）</summary>
          <div className="overflow-x-auto">
            <table className="mt-1 border-collapse text-left">
              <thead><tr><th className="border p-1">原項次／規格</th><th className="border p-1">已保留的量測內容</th></tr></thead>
              <tbody>{sync.removedItems.map((item) => (
                <tr key={item.id}><td className="border p-1">{item.no} · {item.spec} · {item.tool}</td><td className="border p-1">
                  <details><summary className="cursor-pointer">查看原始量測紀錄</summary>
                    <pre className="max-w-xl whitespace-pre-wrap break-all">{JSON.stringify(report.measurements.samplesByItem[item.id] ?? [])}</pre>
                  </details>
                </td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
      {preview && report.status === 'archived' && !report.standardMissing && (
        <div role="region" aria-label="繼續填寫標準差異" className="space-y-2 rounded border border-blue-300 bg-blue-50 p-3 text-slate-800">
          <strong>繼續填寫前，請確認標準差異</strong>
          <div>圖面：{report.snapshot.revision.drawingUrl === preview.snapshot.revision.drawingUrl ? '沿用原圖面' : '更新為目前同版次圖面'}</div>
          <div>公差／量具設定：{JSON.stringify([report.snapshot.preset, report.snapshot.tools]) === JSON.stringify([preview.snapshot.preset, preview.snapshot.tools]) ? '與保存內容相同' : '更新為目前設定'}</div>
          <ul className="space-y-1">{diff.map((item) => <li key={item.id}>第 {item.no} 項：{oldItems.get(item.id)?.spec ?? '新增'} → {item.spec} · {item.tool} · {item.revSymbol || '無設變'}</li>)}</ul>
          {removed.length > 0 && <div>移除項次：{removed.map((item) => item.no).join('、')}，原量測紀錄會保留。</div>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={buttonClass} onClick={() => void onAction('resume', undefined, preview).then((ok) => { if (ok) setPreview(undefined); })}>確認同步並繼續填寫</button>
            <button type="button" disabled={busy} className={buttonClass} onClick={() => setPreview(undefined)}>取消</button>
          </div>
        </div>
      )}
      {confirmComplete && report.status === 'draft' && !report.standardMissing && (
        <div role="region" aria-label="完成報告確認" className="flex flex-wrap items-center gap-2 rounded border border-slate-300 bg-slate-50 p-2">
          <span>完成後保存目前的圖面、設變與量測結果。確認完成這份報告？</span>
          <button type="button" disabled={busy} className={buttonClass} onClick={() => void onAction('complete').then((ok) => { if (ok) setConfirmComplete(false); })}>確認完成報告</button>
          <button type="button" disabled={busy} className={buttonClass} onClick={() => setConfirmComplete(false)}>取消</button>
        </div>
      )}
      {confirmReopen && report.status === 'completed' && !report.standardMissing && (
        <div role="region" aria-label="重新開啟編輯確認" className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-amber-950">
          <span>重新開啟編輯後可修改量測數據、案號與履歷，修改完畢請記得再點「完成報告」。確定解鎖？</span>
          <button type="button" disabled={busy} className={buttonClass} onClick={() => void onAction('reopen').then((ok) => { if (ok) setConfirmReopen(false); })}>確認重新開啟編輯</button>
          <button type="button" disabled={busy} className={buttonClass} onClick={() => setConfirmReopen(false)}>取消</button>
        </div>
      )}
    </section>
  );
}
