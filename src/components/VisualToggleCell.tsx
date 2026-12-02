'use client';

import type { MeasurementJudgment } from '@/lib/measurementJudgment';

interface VisualToggleCellProps {
  value: string;
  status: MeasurementJudgment;
  missing?: boolean;
  disabled?: boolean;
  ariaLabel: string;
  navItem: number;
  navCol: number;
  navSample: number;
  className?: string;
  onChange: (next: string) => void;
  onFocus?: () => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}

function nextCycleValue(current: string): string {
  const norm = current.trim().toUpperCase();
  if (!norm) return 'OK';
  if (norm === 'OK') return 'NG';
  return '';
}

/**
 * 目視判定單擊切換膠囊（左鍵循環 - → OK → NG → -；右鍵快切 NG；支援鍵盤 O / N / Space / Delete）。
 */
export function VisualToggleCell({
  value,
  status,
  missing = false,
  disabled = false,
  ariaLabel,
  navItem,
  navCol,
  navSample,
  className = '',
  onChange,
  onFocus,
  onKeyDown,
}: VisualToggleCellProps) {
  const normalized = value.trim().toUpperCase();
  const display = normalized === 'OK' ? '✓ OK' : normalized === 'NG' ? '✕ NG' : normalized || '—';
  const colorStyle =
    status === 'OK'
      ? 'border-emerald-300 bg-emerald-50 font-bold text-emerald-700 hover:bg-emerald-100'
      : status === 'NG'
        ? 'border-red-500 bg-red-50 font-bold text-red-700 hover:bg-red-100'
        : status === 'INVALID'
          ? 'border-amber-500 bg-amber-50 font-bold text-amber-900'
          : missing
            ? 'border-amber-400 bg-amber-50 text-slate-500 hover:bg-amber-100'
            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100';

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!disabled && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const k = event.key.toUpperCase();
      if (k === 'O') {
        event.preventDefault();
        onChange('OK');
        return;
      }
      if (k === 'N') {
        event.preventDefault();
        onChange('NG');
        return;
      }
      if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault();
        onChange('');
        return;
      }
      if (event.key === ' ') {
        event.preventDefault();
        onChange(nextCycleValue(value));
        return;
      }
    }
    onKeyDown?.(event);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={status === 'INVALID'}
      data-nav-item={navItem}
      data-nav-col={navCol}
      data-nav-sample={navSample}
      data-nav-sub={0}
      title="點一下切換 OK／NG／清除；右鍵快切 NG；鍵盤可按 O / N"
      onClick={() => onChange(nextCycleValue(value))}
      onContextMenu={(event) => {
        if (disabled) return;
        event.preventDefault();
        onChange(normalized === 'NG' ? '' : 'NG');
      }}
      onFocus={onFocus}
      onKeyDown={handleKeyDown}
      className={`rounded border px-1.5 py-0.5 text-center transition disabled:cursor-not-allowed disabled:opacity-60 ${colorStyle} ${className}`}
    >
      {display}
    </button>
  );
}
