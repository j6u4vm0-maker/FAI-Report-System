'use client';

import type { ChangeEvent, RefObject } from 'react';
import {
  BALLOON_SCALE_STEP,
  MAX_BALLOON_SCALE,
  MIN_BALLOON_SCALE,
  stepBalloonScale,
} from '@/lib/drawCanvas';

interface DrawingToolbarProps {
  editable: boolean;
  mode: 'balloon' | 'select' | 'delete';
  selectedItemId: string | null;
  hasRevision: boolean;
  hasDrawing: boolean;
  onRemoveDrawing: () => void;
  uploading: boolean;
  zoom: number;
  balloonScale: number;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onChangeMode: (mode: 'balloon' | 'select' | 'delete') => void;
  onDeleteSelected: (itemId: string) => void;
  onChangeBalloonScale: (nextScale: number) => void;
  onFileChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onRotate: (deltaDeg: 90 | -90) => void;
  onChangeZoom: (nextZoom: number) => void;
  onFitToView: () => void;
}

export function DrawingToolbar({
  editable,
  mode,
  selectedItemId,
  hasRevision,
  hasDrawing,
  onRemoveDrawing,
  uploading,
  zoom,
  balloonScale,
  fileInputRef,
  onChangeMode,
  onDeleteSelected,
  onChangeBalloonScale,
  onFileChange,
  onRotate,
  onChangeZoom,
  onFitToView,
}: DrawingToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        {editable && <>
          <div role="group" aria-label="球標模式" className="inline-flex rounded border border-slate-300 bg-white p-0.5">
            <button type="button" aria-pressed={mode === 'balloon'} onClick={() => onChangeMode('balloon')}
              className={`rounded px-2.5 py-1 font-semibold ${mode === 'balloon' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
              🎯 標記
            </button>
            <button type="button" aria-pressed={mode === 'select'} onClick={() => onChangeMode('select')}
              className={`rounded px-2.5 py-1 font-semibold ${mode === 'select' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
              ✋ 選取
            </button>
          </div>

          <div role="group" aria-label="球標大小" className="flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1 py-0.5">
            <span className="px-1 text-[11px] font-semibold text-slate-600">⭕</span>
            <button type="button" disabled={!hasRevision || balloonScale <= MIN_BALLOON_SCALE}
              onClick={() => onChangeBalloonScale(stepBalloonScale(balloonScale, -BALLOON_SCALE_STEP))}
              title="縮小球標" aria-label="縮小球標"
              className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40">−</button>
            <button type="button" disabled={!hasRevision} onClick={() => onChangeBalloonScale(1)}
              title="點擊重設為 100%" aria-label={`目前球標大小 ${Math.round(balloonScale * 100)}%，點擊重設為 100%`}
              className="min-w-9 rounded px-1 py-0.5 text-center font-mono text-[11px] font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50">
              {Math.round(balloonScale * 100)}%
            </button>
            <button type="button" disabled={!hasRevision || balloonScale >= MAX_BALLOON_SCALE}
              onClick={() => onChangeBalloonScale(stepBalloonScale(balloonScale, BALLOON_SCALE_STEP))}
              title="放大球標" aria-label="放大球標"
              className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40">＋</button>
          </div>
        </>}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {editable && <>
          <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" onChange={onFileChange} />
          <button type="button" disabled={uploading || !hasRevision} onClick={() => fileInputRef.current?.click()}
            className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
            {uploading ? '⏳ 轉換中...' : '📄 上傳／更換 PDF'}
          </button>
        </>}

        <div role="group" aria-label="圖面縮放" title="按住 Ctrl + 滾輪可依游標位置縮放；按住空白鍵或滑鼠中鍵可拖曳平移" className="flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1 py-0.5">
          <button type="button" aria-label="縮小圖面" title="縮小圖面" onClick={() => onChangeZoom(Math.max(0.25, zoom - 0.15))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100">−</button>
          <span className="min-w-10 text-center font-mono font-bold" aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="放大圖面" title="放大圖面" onClick={() => onChangeZoom(Math.min(2.5, zoom + 0.15))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100">＋</button>
        </div>
        <button type="button" title="縮放至最適合目前視窗尺寸" onClick={onFitToView}
          className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100">適應視窗</button>

        <details className="relative">
          <summary aria-label="更多圖面操作"
            className={`cursor-pointer list-none rounded border px-2.5 py-1 font-semibold ${mode === 'delete' ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}>
            {mode === 'delete' ? '刪除模式 ▾' : '更多 ▾'}
          </summary>
          <div className="absolute right-0 top-full z-30 mt-1 min-w-48 space-y-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
            {editable && <>
              <p className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">球標操作</p>
              <button type="button" aria-pressed={mode === 'delete'} onClick={(e) => {
                onChangeMode(mode === 'delete' ? 'select' : 'delete');
                e.currentTarget.closest('details')?.removeAttribute('open');
              }} className={`w-full rounded px-2 py-1.5 text-left ${mode === 'delete' ? 'bg-rose-50 font-semibold text-rose-700' : 'text-slate-700 hover:bg-slate-100'}`}>
                {mode === 'delete' ? '✓ 點選球標刪除（啟用中）' : '點選球標刪除'}
              </button>
              {selectedItemId && <button type="button" onClick={(e) => {
                onDeleteSelected(selectedItemId);
                e.currentTarget.closest('details')?.removeAttribute('open');
              }} className="w-full rounded px-2 py-1.5 text-left font-semibold text-rose-700 hover:bg-rose-50">
                刪除目前選取球標
              </button>}
              <p className="px-2 pt-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">圖面操作</p>
            </>}
            <button type="button" onClick={(e) => {
              onRotate(-90);
              e.currentTarget.closest('details')?.removeAttribute('open');
            }} className="w-full rounded px-2 py-1.5 text-left text-slate-700 hover:bg-slate-100">↺ 左轉 90°</button>
            <button type="button" onClick={(e) => {
              onRotate(90);
              e.currentTarget.closest('details')?.removeAttribute('open');
            }} className="w-full rounded px-2 py-1.5 text-left text-slate-700 hover:bg-slate-100">↻ 右轉 90°</button>
            {editable && hasDrawing && <button type="button" disabled={uploading} onClick={(e) => {
              onRemoveDrawing();
              e.currentTarget.closest('details')?.removeAttribute('open');
            }} className="w-full rounded px-2 py-1.5 text-left text-rose-700 hover:bg-rose-50 disabled:opacity-40">移除圖面…</button>}
          </div>
        </details>
      </div>
    </div>
  );
}
