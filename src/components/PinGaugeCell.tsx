'use client';

import type { MeasurementJudgment } from '@/lib/measurementJudgment';
import { readPinGaugeNumbers, readPinGaugeSample } from '@/lib/pinGauge';
import { formatSampleByTool } from '@/lib/tolerance';
import type { ToolDefinition } from '@/types/fai';

interface PinGaugeCellProps {
  value: string;
  limits: { go: number | null; noGo: number | null };
  tool: string;
  tools: ToolDefinition[];
  status: MeasurementJudgment;
  disabled?: boolean;
  label: string;
  navItem: number;
  navCol: number;
  navSample: number;
  inputClassName: string;
  onChange: (nextValue: string) => void;
  onFocus?: () => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

const limitDisplay = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 15, useGrouping: false });

export function formatPinLimit(limit: number | null, tool: string, tools: ToolDefinition[]): string {
  if (limit === null) return '';
  return formatSampleByTool(String(limit), tool, tools);
}

/**
 * 針規 (P) GO / NO GO 雙欄格，支援單擊一鍵帶入標準 LSL / USL 與跨格鍵盤移動。
 */
export function PinGaugeCell({
  value,
  limits,
  tool,
  tools,
  status,
  disabled = false,
  label,
  navItem,
  navCol,
  navSample,
  inputClassName,
  onChange,
  onFocus,
  onKeyDown,
}: PinGaugeCellProps) {
  const saved = readPinGaugeNumbers(value);
  const legacy = readPinGaugeSample(value);
  const gauge = saved ?? { mode: 'pinGaugeNumbers' as const, go: '', noGo: '' };
  const canFillStandard = limits.go !== null && limits.noGo !== null;
  const defaultGo = formatPinLimit(limits.go, tool, tools);
  const defaultNoGo = formatPinLimit(limits.noGo, tool, tools);

  const updateField = (key: 'go' | 'noGo', next: string) => {
    const updated = { ...gauge, [key]: next };
    onChange(updated.go || updated.noGo ? JSON.stringify({ mode: 'pinGaugeNumbers', go: updated.go, noGo: updated.noGo }) : '');
  };

  const fillStandard = () => {
    if (!canFillStandard || disabled) return;
    onChange(JSON.stringify({ mode: 'pinGaugeNumbers', go: defaultGo, noGo: defaultNoGo }));
  };

  return (
    <div className="flex flex-col items-center gap-0.5">
      {legacy && <span className="text-[9px] text-amber-700">舊值 GO:{legacy.go || '-'} / NO GO:{legacy.noGo || '-'}</span>}
      {!saved && !legacy && value.trim() && <span className="text-[9px] text-amber-700">舊值 {value}</span>}
      <label
        className="flex items-center gap-0.5 text-[9px] leading-none text-slate-600"
        title={`GO 應等於 ${limits.go === null ? '-' : limitDisplay.format(limits.go)}${canFillStandard ? '（雙擊空白格可自動帶入）' : ''}`}
      >
        GO
        <input
          type="text"
          inputMode="decimal"
          disabled={disabled}
          aria-label={`${label} GO`}
          aria-invalid={status === 'INVALID'}
          data-nav-item={navItem}
          data-nav-col={navCol}
          data-nav-sample={navSample}
          data-nav-sub={0}
          value={gauge.go}
          placeholder={limits.go === null ? '-' : limitDisplay.format(limits.go)}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          onDoubleClick={() => { if (!gauge.go && !gauge.noGo) fillStandard(); }}
          onChange={(e) => updateField('go', e.target.value)}
          className={inputClassName}
        />
      </label>
      <label
        className="flex items-center gap-0.5 text-[9px] leading-none text-slate-600"
        title={`NO GO 應等於 ${limits.noGo === null ? '-' : limitDisplay.format(limits.noGo)}${canFillStandard ? '（雙擊空白格可自動帶入）' : ''}`}
      >
        NO GO
        <input
          type="text"
          inputMode="decimal"
          disabled={disabled}
          aria-label={`${label} NO GO`}
          aria-invalid={status === 'INVALID'}
          data-nav-item={navItem}
          data-nav-col={navCol}
          data-nav-sample={navSample}
          data-nav-sub={1}
          value={gauge.noGo}
          placeholder={limits.noGo === null ? '-' : limitDisplay.format(limits.noGo)}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          onDoubleClick={() => { if (!gauge.go && !gauge.noGo) fillStandard(); }}
          onChange={(e) => updateField('noGo', e.target.value)}
          className={inputClassName}
        />
      </label>
      {!disabled && canFillStandard && !gauge.go && !gauge.noGo && (
        <button
          type="button"
          onClick={fillStandard}
          title={`一鍵帶入標準針規 (${defaultGo} / ${defaultNoGo})`}
          className="rounded border border-blue-200 bg-blue-50 px-1 py-0 text-[9px] font-semibold text-blue-700 hover:bg-blue-100"
        >
          帶入標準
        </button>
      )}
    </div>
  );
}
