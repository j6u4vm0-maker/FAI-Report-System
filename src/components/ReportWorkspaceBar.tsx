'use client';

import { useState } from 'react';
import type { MeasurementReport, ReportSummary } from '@/types/fai';

interface ReportWorkspaceBarProps {
  activeReport?: MeasurementReport;
  revisionReports?: ReportSummary[];
  canQuickCreate?: boolean;
  createContextLabel?: string;
  busy: boolean;
  onSelectReport?: (id: string) => void;
  onQuickCreate?: (name: string) => Promise<boolean>;
  onDelete: (id: string, version: number) => Promise<boolean>;
  onRename: (id: string, version: number, name: string) => Promise<boolean>;
  onSearch: () => void;
  onOpenHistory: () => void;
}

const statusLabel: Record<ReportSummary['status'], string> = {
  draft: '填寫中',
  completed: '已完成',
  archived: '保留',
};

export function ReportWorkspaceBar({
  activeReport,
  revisionReports = [],
  canQuickCreate = false,
  createContextLabel = '',
  busy,
  onSelectReport,
  onQuickCreate,
  onDelete,
  onRename,
  onSearch,
  onOpenHistory,
}: ReportWorkspaceBarProps) {
  const [deleting, setDeleting] = useState<MeasurementReport>();
  const [renaming, setRenaming] = useState<{ report: MeasurementReport; name: string }>();
  const [creating, setCreating] = useState<{ name: string; submitting: boolean } | null>(null);

  const dropdownItems = activeReport && !revisionReports.some((r) => r.id === activeReport.id)
    ? [activeReport, ...revisionReports]
    : revisionReports;

  return (
    <section className="border-b border-slate-200 bg-white px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {dropdownItems.length > 0 && onSelectReport && (
          <label className="flex items-center gap-1.5 font-semibold text-slate-700">
            目前報告：
            <select
              aria-label="切換同版次報告"
              disabled={busy}
              value={activeReport?.id ?? ''}
              onChange={(event) => {
                if (event.target.value && event.target.value !== activeReport?.id) {
                  setRenaming(undefined);
                  setDeleting(undefined);
                  onSelectReport(event.target.value);
                }
              }}
              className="max-w-56 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-900 disabled:opacity-40"
            >
              {dropdownItems.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}（{statusLabel[entry.status]}）
                </option>
              ))}
            </select>
          </label>
        )}
        {canQuickCreate && onQuickCreate && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRenaming(undefined);
              setDeleting(undefined);
              const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
              setCreating((prev) => (prev ? null : { name: `FAI ${today}`, submitting: false }));
            }}
            className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
          >
            ＋ 快速新增報告
          </button>
        )}
        <button type="button" disabled={busy} onClick={onSearch} className="rounded bg-blue-600 px-3 py-1.5 font-bold text-white disabled:opacity-40">
          報告管理：搜尋、開啟或複製
        </button>
        <button type="button" disabled={!activeReport || busy}
          onClick={() => { if (activeReport) { setCreating(null); setDeleting(undefined); setRenaming({ report: activeReport, name: activeReport.name }); } }}
          className="rounded border border-slate-300 px-2.5 py-1 font-semibold disabled:opacity-40">報告改名</button>
        <button type="button" disabled={!activeReport || busy} onClick={() => { setCreating(null); setRenaming(undefined); setDeleting(activeReport); }}
          className="rounded border border-red-300 px-2.5 py-1 font-bold text-red-700 disabled:opacity-40">
          刪除報告
        </button>
        <button type="button" disabled={!activeReport || busy} onClick={onOpenHistory}
          className="rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 disabled:opacity-40">
          FAI 履歷 / History
        </button>
        {activeReport && (
          <span className="text-slate-600">
            報告圖面：{activeReport.snapshot.part.drawingNo} · {activeReport.revisionCode}
          </span>
        )}
      </div>
      {creating && (
        <form
          aria-label="快速新增報告"
          className="mt-2 flex flex-wrap items-center gap-2 rounded border border-emerald-200 bg-emerald-50/60 px-2.5 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            const cleanName = creating.name.trim();
            if (!cleanName || creating.submitting || !onQuickCreate) return;
            setCreating((prev) => (prev ? { ...prev, submitting: true } : null));
            void onQuickCreate(cleanName).then((ok) => {
              if (ok) setCreating(null);
              else setCreating((prev) => (prev ? { ...prev, submitting: false } : null));
            });
          }}
        >
          <span className="font-semibold text-emerald-900">{createContextLabel ? `${createContextLabel} · ` : ''}新報告名稱：</span>
          <input
            autoFocus
            required
            maxLength={100}
            disabled={creating.submitting}
            value={creating.name}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => { if (event.key === 'Escape') setCreating(null); }}
            onChange={(event) => setCreating((prev) => (prev ? { ...prev, name: event.target.value } : null))}
            className="w-56 rounded border border-emerald-300 bg-white px-2 py-1"
          />
          <button type="submit" disabled={creating.submitting || !creating.name.trim()} className="rounded bg-emerald-600 px-3 py-1 font-bold text-white disabled:opacity-40">
            {creating.submitting ? '建立中…' : '建立並開啟'}
          </button>
          <button type="button" disabled={creating.submitting} onClick={() => setCreating(null)} className="rounded border bg-white px-3 py-1">取消</button>
        </form>
      )}
      {renaming && (
        <form aria-label="報告改名" className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (!busy && renaming.name.trim()) void onRename(renaming.report.id, renaming.report.version, renaming.name).then((ok) => { if (ok) setRenaming(undefined); });
        }}>
          <label>報告名稱 <input autoFocus required maxLength={100} disabled={busy} value={renaming.name}
            onChange={(event) => setRenaming({ ...renaming, name: event.target.value })} className="rounded border px-2 py-1" /></label>
          <button type="submit" disabled={busy || !renaming.name.trim()} className="rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-40">儲存名稱</button>
          <button type="button" disabled={busy} onClick={() => setRenaming(undefined)} className="rounded border px-3 py-1">取消改名</button>
        </form>
      )}
      {deleting && (
        <div role="alertdialog" aria-label="刪除報告確認" className="mt-2 space-y-2 rounded border border-red-300 bg-red-50 p-3 text-red-900">
          <p>確定永久刪除「{deleting.snapshot.part.partName} · {deleting.revisionCode} · {deleting.name}」？此報告的量測資料將一併刪除，刪除後無法復原。</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void onDelete(deleting.id, deleting.version).then((ok) => { if (ok) setDeleting(undefined); })}
              className="rounded bg-red-700 px-3 py-1 text-white disabled:opacity-40">確認刪除報告</button>
            <button type="button" disabled={busy} onClick={() => setDeleting(undefined)} className="rounded border bg-white px-3 py-1">取消刪除</button>
          </div>
        </div>
      )}
    </section>
  );
}
