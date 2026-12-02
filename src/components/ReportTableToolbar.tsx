'use client';

import { useEffect, useRef, useState } from 'react';
import { ClearMeasurementsButton } from '@/components/ClearMeasurementsButton';
import type { ClearableColumnInfo, ClearScope } from '@/lib/clearMeasurements';
import type { EcSymbolConfig, GeneralTolerancePreset } from '@/types/fai';

interface ReportTableToolbarProps {
  editingStandard: boolean;
  generalTolPresetId: string;
  presets: GeneralTolerancePreset[];
  ecSymbols: EcSymbolConfig[];
  quickMode: boolean;
  quickEcNum: string;
  checkedCount: number;
  clearableCols: ClearableColumnInfo[];
  canUndo?: boolean;
  canRedo?: boolean;
  largeView?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onToggleLargeView?: () => void;
  onChangeGeneralTol: (presetId: string) => void;
  onOpenGeneralTolModal: () => void;
  onToggleQuickMode: () => void;
  onChangeQuickEcNum: (num: string) => void;
  onBatchEc: (ecNum: string, mode: 'add' | 'remove') => void;
  onBatchKey: (isKey: boolean) => void;
  onDeleteBatch: () => void;
  onClearMeasurements: (scope: ClearScope) => void;
  onAddManualItem: () => void;
  onExportDataExcel: () => void;
  onImportDataExcel: (file: File) => void;
}

export function ReportTableToolbar({
  editingStandard,
  generalTolPresetId,
  presets,
  ecSymbols,
  quickMode,
  quickEcNum,
  checkedCount,
  clearableCols,
  canUndo = false,
  canRedo = false,
  largeView = false,
  onUndo,
  onRedo,
  onToggleLargeView,
  onChangeGeneralTol,
  onOpenGeneralTolModal,
  onToggleQuickMode,
  onChangeQuickEcNum,
  onBatchEc,
  onBatchKey,
  onDeleteBatch,
  onClearMeasurements,
  onAddManualItem,
  onExportDataExcel,
  onImportDataExcel,
}: ReportTableToolbarProps) {
  const [excelMenuOpen, setExcelMenuOpen] = useState<boolean>(false);
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const excelMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!excelMenuOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (!excelMenuRef.current?.contains(e.target as Node)) {
        setExcelMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExcelMenuOpen(false);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [excelMenuOpen]);

  const activePresetName = presets.find((p) => p.id === generalTolPresetId)?.name || '';

  if (!editingStandard) {
    return (
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
        <span className="truncate font-semibold text-slate-700">一般公差：{activePresetName || '—'}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleLargeView && (
            <button
              type="button"
              onClick={onToggleLargeView}
              title="切換表格字體與輸入格大小（大字舒適／標準）"
              className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition ${
                largeView
                  ? 'border-blue-400 bg-blue-50 text-blue-800 hover:bg-blue-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {largeView ? '🔍 大字體：開' : '🔍 字體：標準'}
            </button>
          )}
          {onUndo && (
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="復原上一步量測修改 (Ctrl+Z)"
              className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              ↶ 復原
            </button>
          )}
          {onRedo && (
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="重做已復原之修改 (Ctrl+Y)"
              className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              ↷ 重做
            </button>
          )}
          <ClearMeasurementsButton columns={clearableCols} onClearMeasurements={onClearMeasurements} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <label className="shrink-0 font-semibold text-slate-700">一般公差：</label>
          <select
            title={activePresetName}
            className="min-w-[96px] max-w-[190px] flex-1 truncate rounded border border-slate-300 bg-white px-2 py-1"
            value={generalTolPresetId}
            onChange={(e) => onChangeGeneralTol(e.target.value)}
          >
            {presets.map((gt) => (
              <option key={gt.id} value={gt.id}>
                {gt.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onOpenGeneralTolModal}
            title="設定一般公差規則"
            className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
          >
            ⚙️
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={!quickEcNum}
            onClick={onToggleQuickMode}
            className={`whitespace-nowrap rounded px-2 py-1 font-bold transition disabled:opacity-40 ${
              quickMode
                ? 'bg-amber-500 text-white shadow-sm hover:bg-amber-600'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
            title="開啟後，點一下表格設變欄即可快速切換預設符號；點 ▾ 或右鍵可展開完整選單"
          >
            ⚡ 快速{quickMode ? '：開' : ''}
          </button>

          <select
            value={quickEcNum}
            disabled={ecSymbols.length === 0}
            onChange={(e) => onChangeQuickEcNum(e.target.value)}
            className="max-w-[96px] truncate rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-semibold text-slate-800"
            title="選擇快速切換與批次標記的設變符號"
          >
            {ecSymbols.length === 0 && <option value="">無設變符號</option>}
            {ecSymbols.map((s) => (
              <option key={s.num} value={s.num}>
                △{s.num}
                {s.isCurrentChange ? ' (本次)' : ''}
                {s.ecnNo ? ` · ${s.ecnNo}` : ''}
              </option>
            ))}
          </select>

          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onImportDataExcel(file);
            }}
          />

          <div ref={excelMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setExcelMenuOpen((prev) => !prev)}
              title="匯入或匯出圖面球標與規格資料 (.xlsx)"
              className="whitespace-nowrap rounded border border-emerald-300 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              圖面資料 Excel ▾
            </button>

            {excelMenuOpen && (
              <div className="absolute right-0 top-full z-30 mt-1 w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setExcelMenuOpen(false);
                    excelInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-1.5 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  📥 匯入圖面球標與規格
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExcelMenuOpen(false);
                    onExportDataExcel();
                  }}
                  className="flex w-full items-center gap-1.5 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-sky-700 hover:bg-sky-50"
                >
                  📤 匯出圖面球標與規格
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onAddManualItem}
            className="whitespace-nowrap rounded bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700"
          >
            ＋ 新增項次
          </button>
        </div>
      </div>

      {checkedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-rose-200 bg-rose-50/70 px-2 py-1">
          <span className="font-semibold text-slate-700">已勾選 {checkedCount} 筆：</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onBatchKey(true)}
              className="rounded border border-slate-500 bg-white px-2 py-0.5 font-bold text-slate-800 hover:bg-slate-100"
            >
              ▣ 批量設為重點
            </button>
            <button
              type="button"
              onClick={() => onBatchKey(false)}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-100"
            >
              取消重點標示
            </button>
            {quickEcNum && (
              <>
                <button
                  type="button"
                  onClick={() => onBatchEc(quickEcNum, 'add')}
                  className="rounded border border-red-300 bg-white px-2 py-0.5 font-bold text-red-700 hover:bg-rose-100"
                >
                  ＋ 批次標記 △{quickEcNum}
                </button>
                <button
                  type="button"
                  onClick={() => onBatchEc(quickEcNum, 'remove')}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  － 批次移除 △{quickEcNum}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onDeleteBatch}
              className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700"
            >
              🗑️ 批量刪除 ({checkedCount})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
