'use client';

import { useEffect, useRef, useState } from 'react';
import { computeEcPatchForItem, toggleEcNumberInItem } from '@/lib/ecSymbolUtils';
import type { DimensionItem, EcSymbolConfig } from '@/types/fai';

interface EcCellPickerProps {
  item: DimensionItem;
  ecSymbols: EcSymbolConfig[];
  quickMode: boolean;
  quickEcNum: string;
  onUpdateItem: (itemId: string, patch: Partial<DimensionItem>) => void;
  onOpenEcModal?: () => void;
}

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
}

export function EcCellPicker({
  item,
  ecSymbols,
  quickMode,
  quickEcNum,
  onUpdateItem,
  onOpenEcModal,
}: EcCellPickerProps) {
  const [open, setOpen] = useState<boolean>(false);
  const [pos, setPos] = useState<PopoverPos>({ left: 0, top: 0 });
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const openPopover = () => {
    if (anchorRef.current) {
      const rect = anchorRef.current.getBoundingClientRect();
      const estH = Math.min(300, ecSymbols.length * 52 + 76);
      const openUp = rect.bottom + estH > window.innerHeight && rect.top > estH;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - 300));
      setPos(openUp ? { left, bottom: window.innerHeight - rect.top + 4 } : { left, top: rect.bottom + 4 });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScroll = (e: Event) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open]);

  const handleToggleNum = (num: string) => {
    onUpdateItem(item.id, toggleEcNumberInItem(item.ecNums, num, ecSymbols));
  };

  const handleMainClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (quickMode && quickEcNum) {
      handleToggleNum(quickEcNum);
      return;
    }
    if (open) setOpen(false);
    else openPopover();
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (quickMode) {
      if (open) setOpen(false);
      else openPopover();
    } else if (quickEcNum) {
      handleToggleNum(quickEcNum);
    }
  };

  const symbolMap = new Map(ecSymbols.map((s) => [s.num, s]));
  const hasNums = item.ecNums.length > 0;
  const mainTitle = quickMode && quickEcNum
    ? `點一下快速切換 △${quickEcNum}｜右鍵或點 ▾ 展開完整清單`
    : quickEcNum
      ? `點擊展開設變清單｜右鍵快速切換 △${quickEcNum}`
      : '點擊設定設變符號';

  return (
    <div ref={anchorRef} className="relative flex items-center justify-center gap-0.5" onContextMenu={handleContextMenu}>
      <button
        type="button"
        onClick={handleMainClick}
        title={mainTitle}
        className={`flex min-h-[24px] flex-wrap items-center justify-center gap-1 rounded px-1 py-0.5 transition ${
          hasNums
            ? 'hover:bg-slate-100'
            : quickMode && quickEcNum
              ? 'border border-dashed border-amber-400 bg-amber-50/70 text-[10px] font-bold text-amber-800 hover:bg-amber-100'
              : 'border border-dashed border-slate-300 text-[11px] text-slate-400 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-700'
        }`}
      >
        {hasNums ? (
          item.ecNums.map((num) => {
            const cfg = symbolMap.get(num);
            const isCurr = Boolean(cfg?.isCurrentChange);
            return (
              <span
                key={num}
                className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  isCurr ? 'bg-red-600 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                △{num}
              </span>
            );
          })
        ) : (
          <span>{quickMode && quickEcNum ? `+△${quickEcNum}` : '＋'}</span>
        )}
      </button>

      {quickMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (open) setOpen(false);
            else openPopover();
          }}
          title="展開設變符號清單"
          className="rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-slate-200 hover:text-slate-800"
        >
          ▾
        </button>
      )}

      {open && (
        <div
          ref={popoverRef}
          onClick={(e) => e.stopPropagation()}
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
          className="fixed z-50 w-72 rounded-lg border border-slate-300 bg-white p-2.5 text-left shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
            <span className="text-[11px] font-bold text-slate-800">🔺 選擇設變符號 (#{item.no})</span>
            <div className="flex items-center gap-2 text-[10px]">
              {hasNums && (
                <button
                  type="button"
                  onClick={() => onUpdateItem(item.id, computeEcPatchForItem([], ecSymbols))}
                  className="font-semibold text-slate-500 hover:text-rose-600"
                >
                  清除
                </button>
              )}
              {onOpenEcModal && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenEcModal();
                  }}
                  className="font-semibold text-blue-600 hover:underline"
                >
                  設定單號
                </button>
              )}
            </div>
          </div>

          {ecSymbols.length === 0 ? (
            <div className="py-2 text-center text-[11px] text-slate-400">尚未建立設變符號</div>
          ) : (
            <div className="max-h-56 space-y-1 overflow-auto">
              {ecSymbols.map((s) => {
                const checked = item.ecNums.includes(s.num);
                return (
                  <label
                    key={s.num}
                    className={`flex cursor-pointer items-start gap-2 rounded border px-2 py-1.5 transition ${
                      checked
                        ? s.isCurrentChange
                          ? 'border-red-300 bg-rose-50/70'
                          : 'border-slate-300 bg-slate-50'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleNum(s.num)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                            s.isCurrentChange ? 'bg-red-600 text-white' : 'bg-slate-600 text-white'
                          }`}
                        >
                          △{s.num}
                        </span>
                        {s.isCurrentChange && (
                          <span className="rounded bg-rose-100 px-1 py-0.5 text-[9px] font-bold text-red-700">
                            本次變更
                          </span>
                        )}
                        {s.ecnNo && <span className="text-[10px] font-semibold text-slate-700">{s.ecnNo}</span>}
                        {s.date && <span className="text-[10px] text-slate-400">{s.date}</span>}
                      </div>
                      {s.note && <div className="mt-0.5 truncate text-[10px] text-slate-500">{s.note}</div>}
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
