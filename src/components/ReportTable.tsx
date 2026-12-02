'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatPinLimit } from '@/components/PinGaugeCell';
import { ReportTableRow } from '@/components/ReportTableRow';
import { ReportTableToolbar } from '@/components/ReportTableToolbar';
import { SampleGridTable } from '@/components/SampleGridTable';
import { AppearanceCountsModal } from '@/components/AppearanceCountsModal';
import { caseGridRevision, applyCaseGridChanges } from '@/lib/caseGrid';
import { fillAppearanceCounts } from '@/lib/sampleGrid';
import { getActiveBatchColumns, nextRevealableBatch, type BatchViewMode } from '@/lib/batchVisibility';
import {
  BATCH_COLUMNS,
  DEFAULT_SAMPLE_COUNT,
  countMissingBatchSamples,
  findLastFilledSample,
  normalizeSampleCount,
  parseMoldCaveCount,
  readSample,
  sampleRowsForBatch,
  writeSample,
} from '@/lib/batchSamples';
import { getClearableColumnsInfo, type ClearScope } from '@/lib/clearMeasurements';
import { getDefaultQuickEcNum } from '@/lib/ecSymbolUtils';
import { parseAndComputeSpec } from '@/lib/measurementJudgment';
import { getPinGaugeLimits } from '@/lib/pinGauge';
import {
  computeBatchMeasurementStats,
  isAppearanceItem,
  normalizeToWesternDate,
  specificationForBatch,
} from '@/lib/reportLayout';
import { applyMatrixPasteToItems, type EntryFlowMode } from '@/lib/sampleNavigation';
import type {
  BatchRecord,
  DimensionItem,
  EcSymbolConfig,
  GeneralTolerancePreset,
  MoldRecord,
  Revision,
  ToolDefinition,
} from '@/types/fai';

interface ReportTableProps {
  editingStandard: boolean;
  readOnly?: boolean;
  legacyJudgment?: boolean;
  reportMolds?: MoldRecord[];
  currentRev: Revision | null;
  presets: GeneralTolerancePreset[];
  tools: ToolDefinition[];
  ecSymbols: EcSymbolConfig[];
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onChangeGeneralTol: (presetId: string) => void;
  onOpenGeneralTolModal: () => void;
  onUpdateBatch: (batchIdx: number, patch: Partial<BatchRecord>) => void;
  onUpdateReport: (update: (revision: Revision) => Revision) => boolean;
  onUpdateItem: (itemId: string, patch: Partial<DimensionItem>) => void;
  onDeleteItem: (itemId: string) => void;
  onDeleteBatch: (itemIds: string[]) => void;
  onBatchEc: (itemIds: string[], ecNum: string, mode: 'add' | 'remove') => void;
  onBatchKey: (itemIds: string[], isKey: boolean) => void;
  onClearMeasurements: (scope: ClearScope) => void;
  onAddManualItem: () => void;
  onExportDataExcel: () => void;
  onImportDataExcel: (file: File) => void;
  onOpenEcModal?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  largeView?: boolean;
  scrollToRowSeq?: number;
  onUndo?: () => void;
  onRedo?: () => void;
  onToggleLargeView?: () => void;
}

export function ReportTable({
  editingStandard,
  readOnly = false,
  legacyJudgment = false,
  reportMolds = [],
  currentRev,
  presets,
  tools,
  ecSymbols,
  selectedItemId,
  onSelectItem,
  onChangeGeneralTol,
  onOpenGeneralTolModal,
  onUpdateBatch,
  onUpdateReport,
  onUpdateItem,
  onDeleteItem,
  onDeleteBatch,
  onBatchEc,
  onBatchKey,
  onClearMeasurements,
  onAddManualItem,
  onExportDataExcel,
  onImportDataExcel,
  onOpenEcModal,
  canUndo = false,
  canRedo = false,
  largeView = false,
  scrollToRowSeq = 0,
  onUndo,
  onRedo,
  onToggleLargeView,
}: ReportTableProps) {
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [quickMode, setQuickMode] = useState<boolean>(false);
  const [selectedQuickEcNum, setSelectedQuickEcNum] = useState<string>('');
  const [samplePage, setSamplePage] = useState(0);
  const [batchView, setBatchView] = useState<BatchViewMode>('active');
  const [revealedCols, setRevealedCols] = useState<number[]>([]);
  const [sampleError, setSampleError] = useState('');
  const [quickColumn, setQuickColumn] = useState<number | null>(null);
  const [entryFlow, setEntryFlow] = useState<EntryFlowMode>('byDimension');
  const sectionRef = useRef<HTMLElement | null>(null);
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!scrollToRowSeq || !selectedItemId) return;
    tableWrapperRef.current
      ?.querySelector<HTMLElement>(`tr[data-item-id="${CSS.escape(selectedItemId)}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [scrollToRowSeq, selectedItemId]);

  const scrollToLargeBatch = useCallback((column: number) => {
    requestAnimationFrame(() => {
      sectionRef.current
        ?.querySelector<HTMLElement>(`section[data-large-batch="${column}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, []);

  const handleMatrixPaste = useCallback(
    (startItemIndex: number, column: number, startSample: number, matrix: string[][]) => {
      onUpdateReport((original) => ({
        ...original,
        items: applyMatrixPasteToItems(original.items, startItemIndex, column, startSample, matrix, entryFlow, writeSample),
      }));
    },
    [onUpdateReport, entryFlow]
  );

  const handleFillColumnAppearanceOk = useCallback(
    (column: number, itemId: string) => {
      onUpdateReport((original) => {
        const target = original.items.find((it) => it.id === itemId);
        if (!target) return original;
        const last = findLastFilledSample([target], column);
        const count = Math.max(normalizeSampleCount(original.batches[column]?.sampleCount) ?? DEFAULT_SAMPLE_COUNT, last);
        return {
          ...original,
          items: original.items.map((it) => {
            if (it.id !== itemId) return it;
            let samples = it.samples;
            for (let r = 0; r < count; r++) samples = writeSample(samples, column, r, 'OK');
            return { ...it, samples };
          }),
        };
      });
    },
    [onUpdateReport]
  );

  const activePreset = useMemo(
    () => (currentRev ? presets.find((p) => p.id === currentRev.generalTolPresetId) ?? presets[0] ?? null : null),
    [currentRev, presets]
  );

  const handleFillBatchPinStandard = useCallback(
    (itemId: string) => {
      onUpdateReport((original) => ({
        ...original,
        items: original.items.map((it) => {
          if (it.id !== itemId) return it;
          let samples = it.samples;
          for (const col of BATCH_COLUMNS) {
            const batch = original.batches[col];
            if (!batch?.batchNo?.trim()) continue;
            const req = normalizeSampleCount(batch.sampleCount) ?? DEFAULT_SAMPLE_COUNT;
            const spec = parseAndComputeSpec(specificationForBatch(it, col), activePreset, legacyJudgment);
            const limits = getPinGaugeLimits(spec);
            if (limits.go === null || limits.noGo === null) continue;
            const payload = JSON.stringify({
              mode: 'pinGaugeNumbers',
              go: formatPinLimit(limits.go, it.tool, tools),
              noGo: formatPinLimit(limits.noGo, it.tool, tools),
            });
            for (let r = 0; r < req; r++) {
              if (!readSample(samples, col, r).trim()) samples = writeSample(samples, col, r, payload);
            }
          }
          return { ...it, samples };
        }),
      }));
    },
    [onUpdateReport, activePreset, legacyJudgment, tools]
  );
  const lastFilled = useMemo(
    () => (editingStandard || !currentRev ? [] : BATCH_COLUMNS.map((col) => findLastFilledSample(currentRev.items, col))),
    [editingStandard, currentRev]
  );
  const activeBatchColumns = useMemo(
    () => (editingStandard || !currentRev ? BATCH_COLUMNS : getActiveBatchColumns(currentRev, lastFilled, revealedCols)),
    [editingStandard, currentRev, lastFilled, revealedCols]
  );
  const visibleBatchColumns = useMemo(
    () => (batchView === 'all' ? BATCH_COLUMNS : batchView === 'active' ? activeBatchColumns : [batchView]),
    [batchView, activeBatchColumns]
  );
  const realBatchRows = useMemo(
    () => (currentRev ? lastFilled.map((last, col) => sampleRowsForBatch(currentRev.batches[col], last)) : []),
    [currentRev, lastFilled]
  );
  const largeColumns = useMemo(
    () =>
      editingStandard || !currentRev
        ? []
        : BATCH_COLUMNS.filter((col) => (currentRev.batches[col]?.sampleCount ?? lastFilled[col]) > 5 || lastFilled[col] > 5),
    [editingStandard, currentRev, lastFilled]
  );
  const batchSampleRows = useMemo(
    () => realBatchRows.map((rows, col) => (largeColumns.includes(col) ? 0 : rows)),
    [realBatchRows, largeColumns]
  );
  const requiredSampleCounts = useMemo(
    () =>
      currentRev
        ? batchSampleRows.map((_, col) => {
            const batch = currentRev.batches[col];
            return batch?.batchNo?.trim() ? normalizeSampleCount(batch.sampleCount) : undefined;
          })
        : [],
    [currentRev, batchSampleRows]
  );
  const batchStats = useMemo(
    () => (editingStandard || !currentRev ? [] : computeBatchMeasurementStats(currentRev, activePreset, legacyJudgment)),
    [editingStandard, currentRev, activePreset, legacyJudgment]
  );
  const clearableCols = useMemo(
    () => (editingStandard || !currentRev ? [] : getClearableColumnsInfo(currentRev)),
    [editingStandard, currentRev]
  );
  const toggleOne = useCallback(
    (id: string) => setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
    []
  );

  if (!currentRev) {
    return (
      <section className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
        請先選擇或新增品名
      </section>
    );
  }

  const selectableIds = currentRev.items.filter((it) => !isAppearanceItem(it)).map((it) => it.id);
  const validChecked = checkedIds.filter((id) => selectableIds.includes(id));
  const isAllChecked = selectableIds.length > 0 && validChecked.length === selectableIds.length;
  const totalRows = Math.max(DEFAULT_SAMPLE_COUNT, ...batchSampleRows);
  const activePage = Math.min(samplePage, Math.ceil(totalRows / 20) - 1);
  const sampleOffset = activePage * 20;
  const visibleRows = Math.min(20, totalRows - sampleOffset);

  const defaultQuickNum = getDefaultQuickEcNum(ecSymbols);
  const activeQuickEcNum = ecSymbols.some((s) => s.num === selectedQuickEcNum)
    ? selectedQuickEcNum
    : defaultQuickNum;

  const toggleAll = () => setCheckedIds(isAllChecked ? [] : selectableIds);
  const nextBatch = nextRevealableBatch(visibleBatchColumns);
  const allVisibleLarge = visibleBatchColumns.length > 0 && visibleBatchColumns.every((c) => largeColumns.includes(c));
  const wrapperHeightClass =
    largeColumns.length === 0
      ? 'h-[68vh] overflow-auto lg:h-auto lg:min-h-0 lg:flex-1'
      : allVisibleLarge
        ? 'max-h-56 overflow-auto'
        : 'max-h-[45vh] overflow-auto';

  return (
    <section
      ref={sectionRef}
      className={`flex flex-col rounded-lg border border-slate-200 bg-white shadow-sm lg:h-full lg:min-h-0${
        !editingStandard && largeColumns.length > 0 ? ' lg:overflow-auto' : ''
      }`}
    >
      <fieldset disabled={!editingStandard && readOnly} className="contents">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ReportTableToolbar
        key={editingStandard ? 'standard' : 'report'}
        editingStandard={editingStandard}
        generalTolPresetId={currentRev.generalTolPresetId}
        presets={presets}
        ecSymbols={ecSymbols}
        quickMode={quickMode}
        quickEcNum={activeQuickEcNum}
        checkedCount={validChecked.length}
        clearableCols={clearableCols}
        canUndo={canUndo}
        canRedo={canRedo}
        largeView={largeView}
        onUndo={onUndo}
        onRedo={onRedo}
        onToggleLargeView={onToggleLargeView}
        onChangeGeneralTol={onChangeGeneralTol}
        onOpenGeneralTolModal={onOpenGeneralTolModal}
        onToggleQuickMode={() => setQuickMode((prev) => !prev)}
        onChangeQuickEcNum={setSelectedQuickEcNum}
        onBatchEc={(ecNum, mode) => onBatchEc(validChecked, ecNum, mode)}
        onBatchKey={(isKey) => onBatchKey(validChecked, isKey)}
        onDeleteBatch={() => {
          onDeleteBatch(validChecked);
          setCheckedIds([]);
        }}
        onClearMeasurements={onClearMeasurements}
        onAddManualItem={onAddManualItem}
        onExportDataExcel={onExportDataExcel}
        onImportDataExcel={onImportDataExcel}
      />

      {!editingStandard && totalRows > 20 && <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs">
        <button type="button" disabled={activePage === 0} onClick={() => setSamplePage(activePage - 1)} className="rounded border px-2 py-0.5 disabled:opacity-40">上一段</button>
        <span>顯示第 {sampleOffset + 1}～{sampleOffset + visibleRows} 件，共 {totalRows} 件</span>
        <button type="button" disabled={sampleOffset + visibleRows >= totalRows} onClick={() => setSamplePage(activePage + 1)} className="rounded border px-2 py-0.5 disabled:opacity-40">下一段</button>
      </div>}
      {!editingStandard && <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b bg-slate-50 px-2.5 py-1 text-xs">
        <label className="font-semibold text-slate-700" htmlFor="batch-focus">批次檢視</label>
        <select
          id="batch-focus"
          value={String(batchView)}
          onChange={(event) => {
            const val = event.target.value;
            setBatchView(val === 'active' || val === 'all' ? val : Number(val));
          }}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium"
        >
          <option value="active">使用中批次（精簡）</option>
          <option value="all">全部 5 批</option>
          {BATCH_COLUMNS.map((column) => (
            <option key={column} value={column}>
              只看第 {column + 1} 批{currentRev.batches[column]?.batchNo ? ` · ${currentRev.batches[column].batchNo}` : ''}
            </option>
          ))}
        </select>
        {batchView !== 'all' && nextBatch !== undefined && !readOnly && (
          <button
            type="button"
            onClick={() => {
              setRevealedCols((prev) => (prev.includes(nextBatch) ? prev : [...prev, nextBatch]));
              if (typeof batchView === 'number') setBatchView('active');
              requestAnimationFrame(() => {
                tableWrapperRef.current?.querySelector<HTMLInputElement>(`input[data-batch-no="${nextBatch}"]`)?.focus();
              });
            }}
            className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            ＋ 新增第 {nextBatch + 1} 批
          </button>
        )}
        <button
          type="button"
          onClick={() => setEntryFlow((prev) => (prev === 'byDimension' ? 'byPiece' : 'byDimension'))}
          title="切換按 Enter／Tab 時游標方向；並支援方向鍵 ↑↓←→ 與 Excel 多列多欄貼上"
          className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition ${
            entryFlow === 'byPiece'
              ? 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
          }`}
        >
          {entryFlow === 'byPiece' ? '跳格：先測同件 ⇢' : '跳格：先測同尺寸 ↓'}
        </button>
        <span
          title="操作提示：可用方向鍵 ↑↓←→ 移動儲存格，也可直接從 Excel 複製多列多欄貼上"
          className="cursor-help rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-500"
        >
          ? ↑↓←→／Excel貼上
        </span>
      </div>}
      {sampleError && <p role="alert" className="shrink-0 px-3 py-1 text-xs text-red-700">{sampleError}</p>}
      <div ref={tableWrapperRef} className={wrapperHeightClass}>
        <table className={`w-full border-collapse ${!editingStandard && largeView ? 'text-sm' : 'text-xs'}`}>
          <thead className="sticky top-0 z-10 bg-slate-100 text-slate-800">
            {!editingStandard && <>
            <tr className="bg-slate-50 text-[11px]">
              <th colSpan={5} className="border border-slate-300 px-2 py-1 text-left font-bold">
                FAI NO. 案號 / DATE 日期
              </th>
              {visibleBatchColumns.map((c) => {
                const batch = currentRev.batches[c];
                const missing = countMissingBatchSamples(currentRev.items, c, batch);
                const minCount = lastFilled[c];
                const selectedMold = reportMolds.find((mold) => mold.id === batch?.moldId) ?? reportMolds[0];
                const moldCount = parseMoldCaveCount(selectedMold?.moldCave);
                const headerInputWidth = largeView ? 'w-24 sm:w-28 text-xs' : 'w-20 text-[11px]';
                return (
                <th key={c} className="border border-slate-300 px-1 py-1 text-center font-medium">
                  <input
                    type="text"
                    data-batch-no={c}
                    placeholder={`第 ${c + 1} 批案號`}
                    value={currentRev.batches[c]?.batchNo || ''}
                    onChange={(e) => onUpdateBatch(c, { batchNo: e.target.value })}
                    className={`${headerInputWidth} rounded border border-transparent bg-transparent px-1 py-0.5 text-center font-bold hover:border-slate-300 focus:border-blue-500 focus:bg-white focus:outline-none`}
                  />
                  <input
                    type="text"
                    placeholder="YYYY/MM/DD"
                    value={currentRev.batches[c]?.date || ''}
                    onChange={(e) => onUpdateBatch(c, { date: e.target.value })}
                    onBlur={(e) => {
                      const norm = normalizeToWesternDate(
                        e.target.value,
                        currentRev.batches[c]?.batchNo,
                        currentRev.revDate
                      );
                      if (norm !== e.target.value) onUpdateBatch(c, { date: norm });
                    }}
                    className={`mt-0.5 ${headerInputWidth} rounded border border-transparent bg-transparent px-1 py-0.5 text-center text-slate-600 hover:border-slate-300 focus:border-blue-500 focus:bg-white focus:outline-none`}
                  />
                  {reportMolds.length > 0 && <select aria-label={`第 ${c + 1} 批模具`} value={batch?.moldId ?? ''}
                    onChange={(event) => {
                      const nextMoldId = event.target.value;
                      const nextMold = reportMolds.find((mold) => mold.id === nextMoldId);
                      const nextCave = parseMoldCaveCount(nextMold?.moldCave);
                      if (minCount === 0 && nextCave !== undefined) {
                        onUpdateBatch(c, { moldId: nextMoldId, sampleCount: nextCave });
                        if (nextCave > 5) scrollToLargeBatch(c);
                      } else {
                        onUpdateBatch(c, { moldId: nextMoldId });
                      }
                    }}
                    className="mt-0.5 w-24 rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]">
                    <option value="">選模具</option>
                    {reportMolds.map((mold, index) => <option key={mold.id} value={mold.id}>{mold.moldNo || `模具 ${index + 1}`}</option>)}
                  </select>}
                  <div className="mt-0.5 flex items-center justify-center gap-1">
                    <input type="text" inputMode="numeric" key={`${c}-${batch?.sampleCount ?? ''}`}
                      aria-label={`第 ${c + 1} 批樣品數`}
                      placeholder="樣品數" defaultValue={batch?.sampleCount ?? ''}
                      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
                      onBlur={(event) => {
                        const value = event.currentTarget.value.normalize('NFKC').trim();
                        const count = /^\d+$/.test(value) ? normalizeSampleCount(Number(value)) : undefined;
                        if (count === undefined || count < minCount) {
                          setSampleError(count === undefined ? '樣品數請輸入大於 0 的整數。' : `第 ${minCount} 件已有量測值，請先清除後再減少件數。`);
                          event.currentTarget.value = String(batch?.sampleCount ?? '');
                        } else {
                          setSampleError('');
                          onUpdateBatch(c, { sampleCount: count });
                          if (count > 5) scrollToLargeBatch(c);
                        }
                      }}
                      className="w-12 rounded border border-slate-200 bg-white px-0.5 py-0.5 text-center text-[10px] text-slate-700"
                    />
                    <button type="button" aria-label={`第 ${c + 1} 批帶入模穴數`}
                      disabled={moldCount === undefined || moldCount < minCount}
                      title={moldCount === undefined ? '請先選擇模具並設定有效的模穴數' : moldCount < minCount ? `第 ${minCount} 件已有量測值` : `帶入${selectedMold?.moldNo || '模穴數'} ${moldCount} 件`}
                      onClick={() => {
                        if (moldCount === undefined) return;
                        onUpdateBatch(c, { sampleCount: moldCount });
                        if (moldCount > 5) scrollToLargeBatch(c);
                      }}
                      className="rounded border border-blue-200 px-1 py-0.5 text-[10px] text-blue-700 disabled:opacity-40">帶入模穴</button>
                  </div>
                  {largeColumns.includes(c) && (
                    <button
                      type="button"
                      onClick={() => scrollToLargeBatch(c)}
                      className="mt-0.5 block w-full text-[10px] font-semibold text-blue-700 underline hover:text-blue-900"
                    >
                      量測欄位於下方展開 ↓
                    </button>
                  )}
                  {missing > 0 && <div className="mt-0.5 whitespace-nowrap text-[10px] font-semibold text-amber-800" aria-live="polite">漏填 {missing} 格</div>}
                </th>);
              })}
            </tr>
            <tr className="bg-white text-[10px] text-slate-600">
              <th colSpan={5} className="border border-slate-300 px-2 py-0.5 text-left">
                Measurement Q&apos;TY / OK / NG
              </th>
              {visibleBatchColumns.map((c) => {
                const st = batchStats[c];
                return <th key={c} className="border border-slate-300 px-1 py-0.5 text-center font-normal">
                  {st.totalQty > 0 ? (
                    <span>
                      {st.totalQty} / <span className="text-emerald-700">{st.okQty}</span> /{' '}
                      <span className={st.ngQty > 0 ? 'font-bold text-red-600' : ''}>{st.ngQty}</span>
                    </span>
                  ) : (
                    '-'
                  )}
                </th>;
              })}
            </tr>
            </>}
            <tr className="text-xs">
              {editingStandard && (
                <th className="border border-slate-300 px-1.5 py-1.5 text-center">
                  <input type="checkbox" checked={isAllChecked} onChange={toggleAll} title="全選" />
                </th>
              )}
              <th className="border border-slate-300 px-1.5 py-1 text-center">No.</th>
              <th className="border border-slate-300 px-1 py-1 text-center">重點</th>
              <th className="border border-slate-300 px-1 py-1 text-center">設變</th>
              <th className="border border-slate-300 px-2 py-1 text-left">Specification 規格值</th>
              <th className="border border-slate-300 px-1.5 py-1 text-center">Tool 工具</th>
              {!editingStandard && <th colSpan={visibleBatchColumns.length} className="border border-slate-300 px-2 py-1 text-center">
                Dimension Measurement (尺 寸 量 測)
              </th>}
              {editingStandard && <th className="border border-slate-300 px-1.5 py-1 text-center">操作</th>}
            </tr>
          </thead>
          <tbody>
            {currentRev.items.map((item, idx) => (
              <ReportTableRow
                key={item.id}
                editingStandard={editingStandard}
                legacyJudgment={legacyJudgment}
                item={item}
                originalItemLabel={currentRev.wordItemLabels?.[item.id]}
                itemIndex={idx}
                batchSampleRows={batchSampleRows}
                visibleBatchColumns={visibleBatchColumns}
                sampleOffset={sampleOffset}
                visibleRows={visibleRows}
                requiredSampleCounts={requiredSampleCounts}
                activePreset={activePreset}
                tools={tools}
                ecSymbols={ecSymbols}
                quickMode={quickMode}
                quickEcNum={activeQuickEcNum}
                entryFlow={entryFlow}
                isSelected={item.id === selectedItemId}
                isChecked={validChecked.includes(item.id)}
                largeView={!editingStandard && largeView}
                onToggleCheck={toggleOne}
                onSelectItem={onSelectItem}
                onUpdateItem={onUpdateItem}
                onMatrixPaste={editingStandard ? undefined : handleMatrixPaste}
                onFillColumnAppearanceOk={editingStandard || readOnly ? undefined : handleFillColumnAppearanceOk}
                onFillBatchPinStandard={editingStandard || readOnly ? undefined : handleFillBatchPinStandard}
                onDeleteItem={onDeleteItem}
                onOpenEcModal={onOpenEcModal}
              />
            ))}
          </tbody>
        </table>
      </div>
      {!editingStandard && largeColumns.filter((column) => visibleBatchColumns.includes(column)).map(column => {
        const grid = caseGridRevision(currentRev, column);
        const appearance = grid.items.find(isAppearanceItem);
        const count = grid.batches[0].sampleCount ?? DEFAULT_SAMPLE_COUNT;
        const batch = currentRev.batches[column];
        const minCount = lastFilled[column];
        const selectedMold = reportMolds.find(mold => mold.id === batch?.moldId) ?? reportMolds[0];
        const moldCount = parseMoldCaveCount(selectedMold?.moldCave);
        const update = (fn: (revision: Revision) => Revision) =>
          onUpdateReport(original => applyCaseGridChanges(original, fn(caseGridRevision(original, column)), column));
        return <section key={column} data-large-batch={column} className="border-t p-3">
          <div className="sticky top-0 z-20 mb-2 flex flex-wrap items-end gap-2 rounded border border-slate-300 bg-white p-2 text-xs shadow-sm">
            <strong className="self-center">第 {column + 1} 批</strong>
            <label>模具號碼
              <select aria-label={`多件第 ${column + 1} 批模具號碼`} value={batch?.moldId ?? ''}
                onChange={event => {
                  const moldId = event.target.value;
                  const cave = parseMoldCaveCount(reportMolds.find(mold => mold.id === moldId)?.moldCave);
                  if (minCount === 0 && cave !== undefined) onUpdateBatch(column, { moldId, sampleCount: cave });
                  else onUpdateBatch(column, { moldId });
                }} className="ml-1 max-w-32 rounded border border-slate-300 bg-white px-1 py-1">
                <option value="">選模具</option>
                {reportMolds.map((mold,index) => <option key={mold.id} value={mold.id}>{mold.moldNo || `模具 ${index + 1}`}</option>)}
              </select>
            </label>
            <label>FAI 案號
              <input aria-label={`多件第 ${column + 1} 批案號`} value={batch?.batchNo ?? ''}
                onChange={event => onUpdateBatch(column, { batchNo: event.target.value })}
                className="ml-1 w-28 rounded border border-slate-300 px-1 py-1"/>
            </label>
            <label>日期
              <input aria-label={`多件第 ${column + 1} 批日期`} placeholder="YYYY/MM/DD" value={batch?.date ?? ''}
                onChange={event => onUpdateBatch(column, { date: event.target.value })}
                onBlur={event => {
                  const normalized = normalizeToWesternDate(event.target.value, batch?.batchNo, currentRev.revDate);
                  if (normalized !== event.target.value) onUpdateBatch(column, { date: normalized });
                }} className="ml-1 w-24 rounded border border-slate-300 px-1 py-1"/>
            </label>
            <label>樣品數
              <input aria-label={`多件第 ${column + 1} 批樣品數`} type="text" inputMode="numeric"
                key={`large-${column}-${batch?.sampleCount ?? ''}`} defaultValue={batch?.sampleCount ?? ''}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
                onBlur={event => {
                  const value = event.currentTarget.value.normalize('NFKC').trim();
                  const nextCount = /^\d+$/.test(value) ? normalizeSampleCount(Number(value)) : undefined;
                  if (nextCount === undefined || nextCount < minCount) {
                    setSampleError(nextCount === undefined ? '樣品數請輸入大於 0 的整數。' : `第 ${minCount} 件已有量測值，請先清除後再減少件數。`);
                    event.currentTarget.value = String(batch?.sampleCount ?? '');
                  } else {
                    setSampleError('');
                    onUpdateBatch(column, { sampleCount: nextCount });
                  }
                }} className="ml-1 w-16 rounded border border-slate-300 px-1 py-1"/>
            </label>
            <button type="button" disabled={moldCount === undefined || moldCount < minCount}
              onClick={() => { if (moldCount !== undefined) onUpdateBatch(column, { sampleCount: moldCount }); }}
              className="rounded border border-blue-200 px-2 py-1 text-blue-700 disabled:opacity-40">帶入模穴</button>
            {sampleError && <span role="alert" className="text-red-700">{sampleError}</span>}
          </div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
            <span>第 {column + 1} 批 {currentRev.batches[column]?.batchNo || '未填案號'} · {count} 件</span>
            <div className="flex flex-wrap items-center gap-2">
              {appearance && <button type="button" disabled={readOnly} onClick={() => setQuickColumn(column)}
                className="rounded border border-blue-300 px-3 py-1 text-blue-700 disabled:opacity-40">外觀 OK／NG 快填</button>}
              <button type="button" onClick={() => tableWrapperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100">↑ 回到批號欄</button>
            </div>
          </div>
          <SampleGridTable key={column} revision={grid} preset={activePreset} tools={tools} readOnly={readOnly} entryFlow={entryFlow}
            onUpdate={update} selectedItemId={selectedItemId} onSelectItem={onSelectItem}/>
          {appearance && quickColumn === column && !readOnly && <AppearanceCountsModal samples={appearance.samples} total={count}
            onClose={() => setQuickColumn(null)} onApply={(ok,ng) => update(revision => ({...revision, items:revision.items.map(item =>
              isAppearanceItem(item) ? {...item, samples:fillAppearanceCounts(item.samples,0,count,ok,ng)} : item)}))}/>}
        </section>;
      })}
      </div>
      </fieldset>
    </section>
  );
}
