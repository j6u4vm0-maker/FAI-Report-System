'use client';

import { useEffect, useRef, useState } from 'react';
import { LayoutPresetBar } from '@/components/LayoutPresetBar';
import { StandardConflictBanner } from '@/components/StandardConflictBanner';
import type { MeasurementReport, ReportSummary } from '@/types/fai';

interface CompactReportHeaderProps {
  canManageStandard: boolean;
  editingStandard: boolean;
  partName: string;
  drawingNo: string;
  revisionCode: string;
  ecSymbolLabel: string;
  activeReport?: MeasurementReport;
  revisionReports: ReportSummary[];
  canQuickCreate: boolean;
  busy: boolean;
  saving: boolean;
  unsaved: boolean;
  hasError: string;
  saveConflict?: boolean;
  systemRelease?: string;
  readOnly: boolean;
  leftRatio: number;
  onSwitchTab: (tab: 'standard' | 'report') => void;
  onSelectReport: (id: string) => void;
  onQuickCreate: (name: string) => Promise<boolean>;
  onSearchReports: () => void;
  onRequestComplete?: () => void;
  onRequestReopen?: () => void;
  onSaveNow: () => void;
  onBackupStandardExcel?: () => void;
  onReloadStandard?: () => void;
  onExport: (format: 'docx' | 'xlsx' | 'pdf') => void;
  onSelectRatio: (ratio: number) => void;
  onToggleCompactTop: () => void;
}

const statusTag: Record<ReportSummary['status'], string> = {
  draft: '填寫中',
  completed: '已完成',
  archived: '保留',
};

export function CompactReportHeader({
  canManageStandard,
  editingStandard,
  partName,
  drawingNo,
  revisionCode,
  ecSymbolLabel,
  activeReport,
  revisionReports,
  canQuickCreate,
  busy,
  saving,
  unsaved,
  hasError,
  saveConflict = false,
  systemRelease,
  readOnly,
  leftRatio,
  onSwitchTab,
  onSelectReport,
  onQuickCreate,
  onSearchReports,
  onRequestComplete,
  onRequestReopen,
  onSaveNow,
  onBackupStandardExcel,
  onReloadStandard,
  onExport,
  onSelectRatio,
  onToggleCompactTop,
}: CompactReportHeaderProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const exportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!exportRef.current?.contains(event.target as Node)) setExportOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [exportOpen]);

  const dropdownItems = activeReport && !revisionReports.some((r) => r.id === activeReport.id)
    ? [activeReport, ...revisionReports]
    : revisionReports;

  return (
    <header className="border-b border-slate-200 bg-white px-3 py-1.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {canManageStandard && (
            <div className="inline-flex rounded border border-slate-300 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => onSwitchTab('standard')}
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  editingStandard ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                圖面標準
              </button>
              <button
                type="button"
                onClick={() => onSwitchTab('report')}
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  !editingStandard ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                報告填寫
              </button>
            </div>
          )}

          <span
            className="font-bold text-slate-900"
            title={systemRelease ? `系統版本：${systemRelease}` : undefined}
          >
            {partName || '-'}
          </span>
          <span className="text-slate-500">
            {drawingNo || '-'} · {revisionCode || '-'}
          </span>
          {ecSymbolLabel && (
            <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
              設變 {ecSymbolLabel}
            </span>
          )}

          {!editingStandard && dropdownItems.length > 0 && (
            <select
              aria-label="精簡模式切換報告"
              disabled={busy}
              value={activeReport?.id ?? ''}
              onChange={(event) => event.target.value && onSelectReport(event.target.value)}
              className="max-w-44 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-semibold text-slate-900"
            >
              {dropdownItems.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}（{statusTag[entry.status]}）
                </option>
              ))}
            </select>
          )}

          {!editingStandard && canQuickCreate && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
                setQuickName(`FAI ${today}`);
                setQuickOpen((prev) => !prev);
              }}
              className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
            >
              ＋新報告
            </button>
          )}

          {!editingStandard && (
            <button
              type="button"
              disabled={busy}
              onClick={onSearchReports}
              className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-40"
            >
              管理
            </button>
          )}
          {!editingStandard && activeReport?.status === 'draft' && !activeReport?.standardMissing && onRequestComplete && (
            <button
              type="button"
              disabled={busy}
              onClick={onRequestComplete}
              className="rounded border border-emerald-400 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
            >
              ✓ 完成
            </button>
          )}
          {!editingStandard && activeReport?.status === 'completed' && !activeReport?.standardMissing && onRequestReopen && (
            <button
              type="button"
              disabled={busy}
              onClick={onRequestReopen}
              className="rounded border border-amber-400 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
            >
              ✎ 重新編輯
            </button>
          )}

          <span
            role="status"
            className={`text-[11px] font-medium ${
              hasError ? 'text-red-700' : unsaved ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {saving ? '⏳ 儲存中…' : hasError || (unsaved ? '有未儲存變更' : activeReport || editingStandard ? '✓ 已儲存' : '')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <LayoutPresetBar
            leftRatio={leftRatio}
            compactTop
            onSelectRatio={onSelectRatio}
            onToggleCompactTop={onToggleCompactTop}
          />

          <button
            type="button"
            onClick={onSaveNow}
            disabled={(!editingStandard && (!activeReport || readOnly)) || (editingStandard && saveConflict)}
            className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
          >
            💾 儲存
          </button>

          <div className="relative" ref={exportRef}>
            <button
              type="button"
              onClick={() => setExportOpen((prev) => !prev)}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              匯出 ▾
            </button>
            {exportOpen && (
              <div className="absolute right-0 top-full z-30 mt-1 w-40 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                {!editingStandard && (
                  <>
                    <button
                      type="button"
                      disabled={!activeReport}
                      onClick={() => { setExportOpen(false); onExport('docx'); }}
                      className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-blue-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      匯出 Word 報告
                    </button>
                    <button
                      type="button"
                      disabled={!activeReport}
                      onClick={() => { setExportOpen(false); onExport('xlsx'); }}
                      className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      匯出 Excel 報告
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={!editingStandard && !activeReport}
                  onClick={() => { setExportOpen(false); onExport('pdf'); }}
                  className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  匯出 PDF 球標圖面
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {quickOpen && !editingStandard && (
        <form
          aria-label="快速新增報告"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!quickName.trim()) return;
            const ok = await onQuickCreate(quickName.trim());
            if (ok) setQuickOpen(false);
          }}
          className="mt-1.5 flex flex-wrap items-center gap-2 rounded border border-emerald-200 bg-emerald-50/70 px-2 py-1 text-xs"
        >
          <span className="font-semibold text-emerald-900">新報告名稱：</span>
          <input
            autoFocus
            value={quickName}
            maxLength={100}
            onChange={(event) => setQuickName(event.target.value)}
            className="w-56 rounded border border-emerald-300 bg-white px-2 py-0.5 text-slate-900"
          />
          <button type="submit" disabled={busy || !quickName.trim()} className="rounded bg-emerald-700 px-2.5 py-0.5 font-semibold text-white disabled:opacity-40">
            建立
          </button>
          <button type="button" onClick={() => setQuickOpen(false)} className="rounded border bg-white px-2 py-0.5">
            取消
          </button>
        </form>
      )}

      {editingStandard && saveConflict && onReloadStandard && (
        <StandardConflictBanner
          message={hasError}
          saving={saving}
          onBackupExcel={onBackupStandardExcel}
          onReloadStandard={onReloadStandard}
        />
      )}
    </header>
  );
}
