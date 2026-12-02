'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Part } from '@/types/fai';

interface PartSearchSelectProps {
  parts: Part[];
  currentPart: Part | null;
  onSelectPart: (partId: string) => void;
}

export function PartSearchSelect({
  parts,
  currentPart,
  onSelectPart,
}: PartSearchSelectProps) {
  const [open, setOpen] = useState<boolean>(false);
  const [keyword, setKeyword] = useState<string>('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const displayName = (p: Part) => p.partName || p.partNo;
  const currentLabel = currentPart
    ? `${displayName(currentPart)} (${currentPart.drawingNo})`
    : '';

  useEffect(() => {
    if (!open) setKeyword('');
  }, [open, currentPart?.id]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredParts = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return parts;
    return parts.filter(
      (p) =>
        p.partNo.toLowerCase().includes(q) ||
        p.drawingNo.toLowerCase().includes(q) ||
        p.partName.toLowerCase().includes(q)
    );
  }, [parts, keyword]);

  return (
    <div ref={containerRef} className="relative min-w-[210px] text-xs">
      <div className="flex items-center rounded border border-slate-300 bg-white focus-within:border-blue-500">
        <input
          type="text"
          value={open ? keyword : currentLabel}
          placeholder={currentLabel || '搜尋或選擇品名/圖號...'}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setOpen(true);
            setKeyword(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && filteredParts[0]) {
              onSelectPart(filteredParts[0].id);
              setOpen(false);
            }
          }}
          className="w-full rounded-l px-2.5 py-1 text-xs font-medium text-slate-900 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="border-l border-slate-200 px-2 py-1 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          title="展開下拉選單"
        >
          ▾
        </button>
      </div>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-64 w-64 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {filteredParts.length === 0 ? (
            <div className="px-3 py-2 text-slate-400">找不到符合的品名或圖號</div>
          ) : (
            filteredParts.map((p) => {
              const isSelected = p.id === currentPart?.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelectPart(p.id);
                    setOpen(false);
                  }}
                  className={`flex w-full flex-col px-3 py-1.5 text-left hover:bg-blue-50 ${
                    isSelected ? 'bg-blue-50/70 font-bold text-blue-700' : 'text-slate-700'
                  }`}
                >
                  <span>
                    {displayName(p)} ({p.drawingNo})
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
