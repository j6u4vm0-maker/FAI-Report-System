'use client';

import { Fragment, memo, useMemo } from 'react';
import { EcCellPicker } from '@/components/EcCellPicker';
import { PinGaugeCell } from '@/components/PinGaugeCell';
import { SpecSymbolInput } from '@/components/SpecSymbolInput';
import { VisualToggleCell } from '@/components/VisualToggleCell';
import { BATCH_COLUMNS, DEFAULT_SAMPLE_COUNT, hasSampleValue, readSample, writeSample } from '@/lib/batchSamples';
import { isAppearanceItem, specificationForBatch, usesVisualEntry } from '@/lib/reportLayout';
import { formatSampleByTool } from '@/lib/tolerance';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import { getPinGaugeLimits, isPinGauge } from '@/lib/pinGauge';
import { navigateMeasurementCell, parseClipboardMatrix, type EntryFlowMode } from '@/lib/sampleNavigation';
import type {
  DimensionItem,
  EcSymbolConfig,
  GeneralTolerancePreset,
  ToolDefinition,
} from '@/types/fai';

interface ReportTableRowProps {
  editingStandard: boolean;
  legacyJudgment: boolean;
  item: DimensionItem;
  originalItemLabel?: string;
  itemIndex: number;
  batchSampleRows: number[];
  visibleBatchColumns: number[];
  sampleOffset: number;
  visibleRows: number;
  requiredSampleCounts: (number | undefined)[];
  activePreset: GeneralTolerancePreset | null;
  tools: ToolDefinition[];
  ecSymbols: EcSymbolConfig[];
  quickMode: boolean;
  quickEcNum: string;
  entryFlow: EntryFlowMode;
  isSelected: boolean;
  isChecked: boolean;
  largeView?: boolean;
  onToggleCheck: (itemId: string) => void;
  onSelectItem: (itemId: string) => void;
  onUpdateItem: (itemId: string, patch: Partial<DimensionItem>) => void;
  onMatrixPaste?: (startItemIndex: number, column: number, startSample: number, matrix: string[][]) => void;
  onFillColumnAppearanceOk?: (column: number, itemId: string) => void;
  onFillBatchPinStandard?: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onOpenEcModal?: () => void;
}

const limitFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 15, useGrouping: false });

function sameArray<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameItemProps(a: DimensionItem, b: DimensionItem): boolean {
  if (a === b) return true;
  const samePrev =
    a.prevData === b.prevData ||
    (a.prevData?.spec === b.prevData?.spec &&
      a.prevData?.tool === b.prevData?.tool &&
      a.prevData?.revSymbol === b.prevData?.revSymbol &&
      a.prevData?.note === b.prevData?.note);
  return (
    a.id === b.id &&
    a.no === b.no &&
    a.spec === b.spec &&
    a.tool === b.tool &&
    a.isKey === b.isKey &&
    a.revSymbol === b.revSymbol &&
    a.isChanged === b.isChanged &&
    a.samples === b.samples &&
    sameArray(a.ecNums, b.ecNums) &&
    samePrev &&
    a.importedSpecChange === b.importedSpecChange
  );
}

function areRowPropsEqual(prev: ReportTableRowProps, next: ReportTableRowProps): boolean {
  return (
    prev.editingStandard === next.editingStandard &&
    prev.legacyJudgment === next.legacyJudgment &&
    prev.originalItemLabel === next.originalItemLabel &&
    prev.itemIndex === next.itemIndex &&
    prev.sampleOffset === next.sampleOffset &&
    prev.visibleRows === next.visibleRows &&
    prev.activePreset === next.activePreset &&
    prev.tools === next.tools &&
    prev.ecSymbols === next.ecSymbols &&
    prev.quickMode === next.quickMode &&
    prev.quickEcNum === next.quickEcNum &&
    prev.entryFlow === next.entryFlow &&
    prev.isSelected === next.isSelected &&
    prev.isChecked === next.isChecked &&
    prev.largeView === next.largeView &&
    prev.onToggleCheck === next.onToggleCheck &&
    prev.onSelectItem === next.onSelectItem &&
    prev.onUpdateItem === next.onUpdateItem &&
    prev.onMatrixPaste === next.onMatrixPaste &&
    prev.onFillColumnAppearanceOk === next.onFillColumnAppearanceOk &&
    prev.onFillBatchPinStandard === next.onFillBatchPinStandard &&
    prev.onDeleteItem === next.onDeleteItem &&
    prev.onOpenEcModal === next.onOpenEcModal &&
    sameArray(prev.batchSampleRows, next.batchSampleRows) &&
    sameArray(prev.visibleBatchColumns, next.visibleBatchColumns) &&
    sameArray(prev.requiredSampleCounts, next.requiredSampleCounts) &&
    sameItemProps(prev.item, next.item)
  );
}

const ReportTableRowComponent = function ReportTableRow({
  editingStandard,
  legacyJudgment,
  item,
  originalItemLabel,
  itemIndex,
  batchSampleRows,
  visibleBatchColumns,
  sampleOffset,
  visibleRows,
  requiredSampleCounts,
  activePreset,
  tools,
  ecSymbols,
  quickMode,
  quickEcNum,
  entryFlow,
  isSelected,
  isChecked,
  largeView = false,
  onToggleCheck,
  onSelectItem,
  onUpdateItem,
  onMatrixPaste,
  onFillColumnAppearanceOk,
  onFillBatchPinStandard,
  onDeleteItem,
  onOpenEcModal,
}: ReportTableRowProps) {
  const parsed = useMemo(
    () => parseAndComputeSpec(item.spec, activePreset, legacyJudgment),
    [item.spec, activePreset, legacyJudgment]
  );
  const importedSpecChange = item.importedSpecChange;
  const batchSpecifications = useMemo(
    () =>
      BATCH_COLUMNS.map((col) => {
        const spec = specificationForBatch({ spec: item.spec, importedSpecChange } as DimensionItem, col);
        return spec === item.spec ? parsed : parseAndComputeSpec(spec, activePreset, legacyJudgment);
      }),
    [item.spec, importedSpecChange, parsed, activePreset, legacyJudgment]
  );
  const pinGauge = isPinGauge(item.tool);
  const pinLimits = getPinGaugeLimits(parsed);
  const isApp = isAppearanceItem(item);
  const isEyeTool = usesVisualEntry(item);
  const rowSpan = editingStandard ? 1 : visibleRows;
  const showLimit = (value: number | null) => value === null ? '-' : limitFormat.format(value);
  const rowBg = isSelected ? 'bg-amber-50' : item.isChanged ? 'bg-rose-50/30' : 'bg-white';

  const handleSampleChange = (column: number, row: number, value: string): void => {
    onUpdateItem(item.id, { samples: writeSample(item.samples, column, row, value) });
  };

  const handleSamplePaste = (event: React.ClipboardEvent<HTMLInputElement>, column: number, row: number): void => {
    const text = event.clipboardData.getData('text/plain');
    if (!/[\t\r\n]/.test(text)) return;
    event.preventDefault();
    const matrix = parseClipboardMatrix(text);
    if (matrix.length <= 1 && (matrix[0]?.length ?? 0) <= 1) {
      const single = (matrix[0]?.[0] ?? '').trim();
      if (single) handleSampleChange(column, row, single);
      return;
    }
    if (onMatrixPaste) {
      onMatrixPaste(itemIndex, column, row, matrix);
      return;
    }
    let samples = item.samples;
    matrix.flat().forEach((value, offset) => { samples = writeSample(samples, column, row + offset, value); });
    onUpdateItem(item.id, { samples });
  };

  const handleSampleKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
    navigateMeasurementCell(e.currentTarget.closest('table'), e.currentTarget, e, entryFlow);
  };

  const handleSpecKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Tab' && e.key !== 'Enter') return;
    e.preventDefault();
    const goBack = e.key === 'Tab' && e.shiftKey;
    const nextIdx = itemIndex + (goBack ? -1 : 1);
    const target = document.querySelector<HTMLInputElement>(
      `input[data-spec-idx="${nextIdx}"]:not(:disabled)`
    );
    target?.focus();
    target?.select();
  };

  return (
    <Fragment>
      {Array.from({ length: rowSpan }, (_, rowIndex) => {
        const rIdx = editingStandard ? 0 : sampleOffset + rowIndex;
        return (
        <tr key={`${item.id}_r${rIdx}`} data-item-id={rowIndex === 0 ? item.id : undefined} onClick={() => onSelectItem(item.id)} className={rowBg}>
          {rowIndex === 0 && (
            <>
              {editingStandard && (
                <td rowSpan={rowSpan} className="border border-slate-300 px-1 py-1 text-center align-middle" onClick={(e) => e.stopPropagation()}>
                  {!isApp && <input type="checkbox" checked={isChecked} onChange={() => onToggleCheck(item.id)} />}
                </td>
              )}
              <td rowSpan={rowSpan} className="border border-slate-300 px-1.5 py-1 text-center align-middle font-bold">
                <div className="flex flex-col items-center gap-0.5">
                  <span className={`inline-flex h-6 w-6 items-center justify-center ${largeView && !editingStandard ? 'text-sm' : 'text-xs'} ${item.isKey ? 'border-2 border-slate-900' : ''}`}>
                    {item.no}
                  </span>
                  {item.revSymbol && <span className="text-[10px] font-bold text-red-600">{item.revSymbol}</span>}
                  {originalItemLabel && originalItemLabel !== String(item.no) &&
                    <span className="text-[10px] font-normal text-slate-600">原項次 {originalItemLabel}</span>}
                </div>
              </td>
              <td rowSpan={rowSpan} className="border border-slate-300 px-1 py-1 text-center align-middle">
                <input type="checkbox" title="重點尺寸" checked={item.isKey} disabled={!editingStandard} onChange={(e) => onUpdateItem(item.id, { isKey: e.target.checked })} />
              </td>
              <td rowSpan={rowSpan} className="min-w-[56px] border border-slate-300 px-1 py-1 align-middle">
                {editingStandard && (onOpenEcModal || ecSymbols.length > 0 || item.ecNums.length > 0) ? (
                  <EcCellPicker
                    item={item}
                    ecSymbols={ecSymbols}
                    quickMode={quickMode}
                    quickEcNum={quickEcNum}
                    onUpdateItem={onUpdateItem}
                    onOpenEcModal={onOpenEcModal}
                  />
                ) : (
                  <div className="text-center text-slate-500">{item.revSymbol || '—'}</div>
                )}
              </td>
              <td rowSpan={rowSpan} className={`border border-slate-300 px-1.5 py-1 align-top ${largeView && !editingStandard ? 'min-w-[8rem]' : ''}`}>
                {editingStandard ? (
                  <SpecSymbolInput
                    value={item.spec}
                    disabled={isApp}
                    placeholder="例: 19.80±0.30"
                    dataSpecIdx={itemIndex}
                    onFocusSelect={() => onSelectItem(item.id)}
                    onKeyDown={handleSpecKeyDown}
                    onChange={(nextSpec) => onUpdateItem(item.id, { spec: nextSpec })}
                  />
                ) : (
                  <div className={`break-words font-bold text-slate-900 ${largeView ? 'text-sm leading-snug' : 'text-xs'}`}>
                    {isApp ? '外觀' : item.spec}
                  </div>
                )}
                {!isApp && <div className={`mt-1 ${largeView && !editingStandard ? 'text-xs' : 'text-[10px]'} ${!legacyJudgment && parsed.tolType === 'custom' && !isEyeTool ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
                  {pinGauge ? `GO ${showLimit(pinLimits.go)} ／ NO GO ${showLimit(pinLimits.noGo)}` : !legacyJudgment && (parsed.tolType === 'custom' || parsed.tolType === 'reference') ? parsed.tolTypeLabel : `上下限: ${showLimit(parsed.lsl)} ~ ${showLimit(parsed.usl)}`}
                </div>}
                {pinGauge && !editingStandard && pinLimits.go !== null && pinLimits.noGo !== null && onFillBatchPinStandard && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onFillBatchPinStandard(item.id);
                    }}
                    title="將所有已填案號批次之空白針規格自動填入標準 GO / NO GO"
                    className="mt-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    ⚡ 整批填標準針規
                  </button>
                )}
                {item.isChanged && item.prevData?.spec && <div className={`mt-0.5 ${largeView && !editingStandard ? 'text-xs' : 'text-[10px]'} text-rose-600`}>前次: {item.prevData.spec}</div>}
                {(item.importedSpecChange?.note || item.prevData?.note) &&
                  <div className={`${largeView && !editingStandard ? 'text-xs' : 'text-[10px]'} text-slate-600`}>{item.importedSpecChange?.note || item.prevData?.note}</div>}
              </td>
              <td rowSpan={rowSpan} className="border border-slate-300 px-1 py-1 text-center align-middle">
                {editingStandard ? (
                  <>
                    <select
                      value={isApp ? 'E' : item.tool}
                      disabled={isApp}
                      onChange={(e) => onUpdateItem(item.id, { tool: e.target.value })}
                      title={tools.find((t) => t.code === item.tool)?.name || item.tool}
                      className="w-28 rounded border border-slate-200 bg-white px-1 py-0.5 text-xs font-bold disabled:bg-slate-100"
                    >
                      {!tools.some((tool) => tool.code === (isApp ? 'E' : item.tool)) && (
                        <option value={isApp ? 'E' : item.tool} disabled>
                          {item.tool || '未指定'}（缺少量具設定）
                        </option>
                      )}
                      {tools.map((t) => (
                        <option key={t.code} value={t.code}>
                          {t.code} - {t.name}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 text-[10px] text-slate-500">{tools.find((t) => t.code === (isApp ? 'E' : item.tool))?.name ?? ''}</div>
                  </>
                ) : (
                  <div className="flex flex-col items-center leading-tight" title={tools.find((t) => t.code === (isApp ? 'E' : item.tool))?.name || item.tool}>
                    <span className={`font-bold text-slate-900 ${largeView ? 'text-sm' : 'text-xs'}`}>{isApp ? 'E' : item.tool || '—'}</span>
                    <span className={`max-w-[5.5rem] truncate ${largeView ? 'text-[11px]' : 'text-[10px]'} text-slate-600`}>
                      {tools.find((t) => t.code === (isApp ? 'E' : item.tool))?.name ?? '缺少設定'}
                    </span>
                  </div>
                )}
              </td>
            </>
          )}

          {!editingStandard && visibleBatchColumns.map((cIdx) => {
            const cellBorder = 'border border-slate-300 px-1 py-0.5 text-center';
            if (rIdx >= batchSampleRows[cIdx]) {
              return <td key={cIdx} className={`${cellBorder} bg-slate-100`} />;
            }
            const val = readSample(item.samples, cIdx, rIdx);
            const batchSpec = batchSpecifications[cIdx];
            const status = evaluateMeasurement(val, batchSpec, isEyeTool, legacyJudgment, item.tool);
            const required = rIdx < (requiredSampleCounts[cIdx] ?? 0);
            const missing = required && !hasSampleValue(val);
            const sampleLabel = `第 ${cIdx + 1} 批、項次 ${item.no}、第 ${rIdx + 1} 件${missing ? '（未填）' : ''}`;
            const cellCls = `${largeView ? 'w-20 sm:w-24 py-1 text-sm font-semibold' : 'w-16 py-0.5 text-[11px]'} rounded border px-1 text-center font-mono ${
              status === 'NG' ? 'border-red-500 bg-red-50 font-bold text-red-700'
                : status === 'INVALID' ? 'border-amber-500 bg-amber-50 text-amber-900'
                : missing ? 'border-amber-400 bg-amber-50' : 'border-slate-300'
            }`;
            return (
              <td key={cIdx} className={cellBorder} title={item.importedSpecChange ? batchSpec.raw : undefined}>
                {isApp && rowIndex === 0 && onFillColumnAppearanceOk && (
                  <div className="mb-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFillColumnAppearanceOk(cIdx, item.id);
                      }}
                      title="此批外觀全部填為 OK"
                      className="rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      ✓ 全OK
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-center gap-0.5">
                {batchSampleRows[cIdx] > DEFAULT_SAMPLE_COUNT && (
                  <span className="w-3 text-right text-[9px] tabular-nums text-slate-500" aria-hidden="true">{rIdx + 1}</span>
                )}
                {pinGauge ? (
                  <PinGaugeCell
                    value={val}
                    limits={getPinGaugeLimits(batchSpec)}
                    tool={item.tool}
                    tools={tools}
                    status={status}
                    label={sampleLabel}
                    navItem={itemIndex}
                    navCol={cIdx}
                    navSample={rIdx}
                    inputClassName={`${largeView ? 'w-24 py-1 text-xs' : 'w-[4.7rem] py-0.5 text-[10px]'} rounded border px-0.5 ${status === 'NG' ? 'border-red-500 bg-red-50 font-bold text-red-700' : status === 'INVALID' ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-300'}`}
                    onChange={(nextVal) => handleSampleChange(cIdx, rIdx, nextVal)}
                    onFocus={() => onSelectItem(item.id)}
                    onKeyDown={handleSampleKeyDown}
                  />
                ) : isEyeTool ? (
                  <VisualToggleCell
                    value={val}
                    status={status}
                    missing={missing}
                    ariaLabel={sampleLabel}
                    navItem={itemIndex}
                    navCol={cIdx}
                    navSample={rIdx}
                    className={largeView ? 'w-20 sm:w-24 py-1 font-mono text-sm' : 'w-16 font-mono text-[11px]'}
                    onChange={(nextVal) => handleSampleChange(cIdx, rIdx, nextVal)}
                    onFocus={() => onSelectItem(item.id)}
                    onKeyDown={handleSampleKeyDown}
                  />
                ) : (
                  <input
                    type="text"
                    data-sample-column={cIdx}
                    data-nav-item={itemIndex}
                    data-nav-col={cIdx}
                    data-nav-sample={rIdx}
                    data-nav-sub={0}
                    aria-label={sampleLabel}
                    aria-invalid={status === 'INVALID'}
                    title={status === 'INVALID' ? '量測格式或規格有誤' : undefined}
                    value={val}
                    onFocus={() => onSelectItem(item.id)}
                    onKeyDown={handleSampleKeyDown}
                    onPaste={(e) => handleSamplePaste(e, cIdx, rIdx)}
                    onChange={(e) => handleSampleChange(cIdx, rIdx, e.target.value)}
                    onBlur={(e) => {
                      const formatted = formatSampleByTool(e.target.value, item.tool, tools);
                      if (formatted !== val) handleSampleChange(cIdx, rIdx, formatted);
                    }}
                    className={cellCls}
                  />
                )}
                </div>
              </td>
            );
          })}

          {editingStandard && rowIndex === 0 && (
            <td rowSpan={rowSpan} className="border border-slate-300 px-1 py-1 text-center align-middle">
              {!isApp && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteItem(item.id);
                  }}
                  className="rounded border border-rose-200 px-1.5 py-0.5 text-rose-600 hover:bg-rose-50"
                >
                  刪除
                </button>
              )}
            </td>
          )}
        </tr>
      );})}
    </Fragment>
  );
};

export const ReportTableRow = memo(ReportTableRowComponent, areRowPropsEqual);
