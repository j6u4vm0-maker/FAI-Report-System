'use client';

import { useEffect, useRef, useState } from 'react';
import type { ClearableColumnInfo, ClearScope } from '@/lib/clearMeasurements';

interface ClearMeasurementsButtonProps {
  columns: ClearableColumnInfo[];
  onClearMeasurements: (scope: ClearScope) => void;
}

function formatScopeLabel(scope: ClearScope, columns: ClearableColumnInfo[]): string {
  if (scope === 'all') return '全部 5 欄';
  const col = columns.find((c) => c.colIdx === scope);
  const batchSuffix = col?.batchNo ? ` (${col.batchNo})` : '';
  return `第 ${scope + 1} 欄${batchSuffix}`;
}

export function ClearMeasurementsButton({
  columns,
  onClearMeasurements,
}: ClearMeasurementsButtonProps) {
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [pendingScope, setPendingScope] = useState<ClearScope | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const hasAnyData = columns.some((c) => c.hasData);

  const closeMenu = () => {
    setMenuOpen(false);
    setPendingScope(null);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) closeMenu();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleConfirm = () => {
    if (pendingScope === null) return;
    const targetScope = pendingScope;
    closeMenu();
    onClearMeasurements(targetScope);
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setPendingScope(null);
          setMenuOpen((prev) => !prev);
        }}
        title="快速清除指定欄或全部 5 欄的尺寸量測數值、FAI 案號/日期與儀器編號"
        className="whitespace-nowrap rounded border border-rose-300 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
      >
        🧹 清除量測 ▾
      </button>

      {menuOpen && (
        <div className="absolute left-0 top-full z-30 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg">
          {pendingScope === null ? (
            <>
              <div className="mb-1 rounded bg-slate-50 px-2 py-1 text-[11px] leading-snug text-slate-500">
                清除尺寸數值、FAI 案號/日期、儀器編號（保留第 1 項「外觀」）
              </div>

              <button
                type="button"
                disabled={!hasAnyData}
                onClick={() => setPendingScope('all')}
                className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>🗑️ 清除全部 5 欄</span>
                {!hasAnyData && <span className="text-[10px] font-normal text-slate-400">已空白</span>}
              </button>

              <div className="my-1 border-t border-slate-100" />
              <div className="px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                或指定單一欄位清除：
              </div>

              {columns.map((col) => (
                <button
                  key={col.colIdx}
                  type="button"
                  disabled={!col.hasData}
                  onClick={() => setPendingScope(col.colIdx)}
                  className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="truncate">
                    第 {col.colIdx + 1} 欄
                    {col.batchNo ? (
                      <span className="ml-1 font-mono text-[11px] text-slate-500">
                        ({col.batchNo})
                      </span>
                    ) : null}
                  </span>
                  {!col.hasData && (
                    <span className="shrink-0 text-[10px] text-slate-400">已空白</span>
                  )}
                </button>
              ))}
            </>
          ) : (
            <div className="space-y-2 p-1.5">
              <div className="rounded border border-rose-200 bg-rose-50 p-2 text-xs">
                <div className="font-bold text-rose-800">
                  ⚠️ 確認清除「{formatScopeLabel(pendingScope, columns)}」？
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-rose-700">
                  <li>清空第 2 項起之尺寸量測數值</li>
                  <li>清空該欄 FAI 案號、日期與儀器編號</li>
                  <li>保留第 1 項「外觀」目前選項</li>
                </ul>
              </div>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingScope(null)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="rounded bg-rose-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-rose-700"
                >
                  確認清除
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
