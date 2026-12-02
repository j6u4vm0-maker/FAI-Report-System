'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface SpecSymbolInputProps {
  value: string;
  disabled?: boolean;
  placeholder?: string;
  dataSpecIdx: number;
  onFocusSelect: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onChange: (nextVal: string) => void;
  onPaste?: React.ClipboardEventHandler<HTMLInputElement>;
}

interface BarPos {
  left: number;
  top?: number;
  bottom?: number;
}

const QUICK_SYMBOLS: Array<{ label: string; token: string; title: string }> = [
  { label: '±', token: '±', title: '正負公差 ±（也可直接打 +- 自動轉換）' },
  { label: '+', token: '+', title: '正公差 +' },
  { label: '-', token: '-', title: '負公差 -' },
  { label: '/', token: '/', title: '上下公差分隔 /（例: +0.2/-0）' },
  { label: 'Ø', token: 'Ø', title: '直徑符號 Ø（也可打 o/ 自動轉換）' },
  { label: '°', token: '°', title: '角度符號 °（也可在數字後打 deg 自動轉換）' },
  { label: 'R', token: 'R', title: '半徑符號 R' },
  { label: '( )', token: '()', title: '將選取文字或目前規格設為參考尺寸 ( )' },
];

function applyAutoSymbolShorthand(beforeCursor: string): string {
  return beforeCursor
    .replace(/(?:\+-|＋－|\+－|＋-)$/, '±')
    .replace(/[oO]\/$/, 'Ø')
    .replace(/(\d)deg$/i, '$1°')
    .replace(/>=$/, '≥')
    .replace(/<=$/, '≤');
}

export function SpecSymbolInput({
  value,
  disabled = false,
  placeholder,
  dataSpecIdx,
  onFocusSelect,
  onKeyDown,
  onChange,
  onPaste,
}: SpecSymbolInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const composingRef = useRef<boolean>(false);
  const [focused, setFocused] = useState<boolean>(false);
  const [pos, setPos] = useState<BarPos>({ left: 0, top: 0 });

  const updatePosition = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const openUp = rect.bottom + 42 > window.innerHeight && rect.top > 48;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 260));
    setPos(
      openUp
        ? { left, bottom: window.innerHeight - rect.top + 4 }
        : { left, top: rect.bottom + 4 }
    );
  }, []);

  useEffect(() => {
    if (!focused) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [focused, updatePosition]);

  const setCaretAsync = (nextCaret: number) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (composingRef.current) {
      onChange(raw);
      return;
    }
    const caret = e.target.selectionStart ?? raw.length;
    const before = raw.slice(0, caret);
    const after = raw.slice(caret);
    const replacedBefore = applyAutoSymbolShorthand(before);
    if (replacedBefore !== before) {
      onChange(replacedBefore + after);
      setCaretAsync(replacedBefore.length);
      return;
    }
    onChange(raw);
  };

  const handleInsertToken = (token: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;

    if (token === '()') {
      if (start !== end) {
        const nextVal = `${value.slice(0, start)}(${value.slice(start, end)})${value.slice(end)}`;
        onChange(nextVal);
        setCaretAsync(end + 2);
        return;
      }
      const trimmed = value.trim();
      if (trimmed) {
        const unwrapped = trimmed.match(/^[（(](.*)[)）]$/);
        const nextVal = unwrapped ? unwrapped[1] : `(${trimmed})`;
        onChange(nextVal);
        setCaretAsync(nextVal.length);
        return;
      }
      onChange('()');
      setCaretAsync(1);
      return;
    }

    const nextVal = `${value.slice(0, start)}${token}${value.slice(end)}`;
    onChange(nextVal);
    setCaretAsync(start + token.length);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        data-spec-idx={dataSpecIdx}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={() => {
          onFocusSelect();
          if (!disabled) {
            updatePosition();
            setFocused(true);
          }
        }}
        onBlur={() => setFocused(false)}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          const raw = e.currentTarget.value;
          const caret = e.currentTarget.selectionStart ?? raw.length;
          const before = raw.slice(0, caret);
          const replaced = applyAutoSymbolShorthand(before);
          if (replaced !== before) {
            onChange(replaced + raw.slice(caret));
            setCaretAsync(replaced.length);
          }
        }}
        onKeyDown={onKeyDown}
        onChange={handleInputChange}
        onPaste={onPaste}
        className="w-28 rounded border border-slate-200 px-1.5 py-0.5 font-medium focus:border-blue-500 focus:outline-none disabled:bg-slate-100"
      />

      {focused && !disabled && (
        <div
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-50 flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1 shadow-lg"
        >
          {QUICK_SYMBOLS.map((sym) => (
            <button
              key={sym.label}
              type="button"
              title={sym.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                handleInsertToken(sym.token);
              }}
              className="min-w-[24px] rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-bold text-slate-800 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700"
            >
              {sym.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
