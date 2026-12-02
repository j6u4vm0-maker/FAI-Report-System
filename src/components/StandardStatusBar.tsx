'use client';

import { useState } from 'react';
import { formatMoldCavities, moldsForRevision } from '@/lib/reportRecords';
import type { MoldRecord, Revision } from '@/types/fai';

interface StandardStatusBarProps {
  currentRev: Revision | null;
  savePending: boolean;
  saving: boolean;
  draftUsesCurrentRevision: boolean;
  onUpdateMolds: (nextMolds: MoldRecord[]) => void;
  onCompleteStandard: () => void;
}

/**
 * 精簡版圖面檢驗標準狀態列，將多組模具管理折疊收整以釋放看圖與對表垂直空間。
 */
export function StandardStatusBar({
  currentRev,
  savePending,
  saving,
  draftUsesCurrentRevision,
  onUpdateMolds,
  onCompleteStandard,
}: StandardStatusBarProps) {
  const [moldsExpanded, setMoldsExpanded] = useState(false);
  const molds = currentRev ? moldsForRevision(currentRev) : [];
  const unplacedCount = currentRev?.items.filter((item) => item.no > 1 && item.x < 0 && item.y < 0).length ?? 0;
  const moldSummary = molds.length ? formatMoldCavities(molds) || molds.map((m, i) => m.moldNo || `模具 ${i + 1}`).join('；') : '未設定';
  const isCompleted = Boolean(currentRev?.standardCompleted && !savePending);

  return (
    <section className="border-b border-slate-200 bg-white px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded px-2 py-0.5 font-bold ${
              isCompleted ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
            }`}
          >
            標準狀態：{isCompleted ? '已完成' : '待完成'}
          </span>

          <button
            type="button"
            disabled={!currentRev}
            aria-expanded={moldsExpanded}
            onClick={() => setMoldsExpanded((prev) => !prev)}
            className="flex items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <span className="font-semibold">模具 ({molds.length})：</span>
            <span className="max-w-xs truncate text-slate-600">{moldSummary}</span>
            <span className="text-[10px] text-blue-700">{moldsExpanded ? '收合 ▴' : '編輯 ▾'}</span>
          </button>

          {unplacedCount > 0 && (
            <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800" title="先選取右側未定位的項次，再用球標模式點選圖面位置。">
              尚有 {unplacedCount} 顆球標待定位圖面
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={!currentRev || isCompleted || saving}
          title="完成後可在實際報告填寫中新增報告；同版次填寫中的報告會同步此標準。"
          onClick={onCompleteStandard}
          className="rounded bg-blue-600 px-3 py-1 font-bold text-white hover:bg-blue-700 disabled:opacity-40"
        >
          完成並啟用標準
        </button>
      </div>

      {moldsExpanded && currentRev && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
          <span className="font-semibold text-slate-700">模具資訊：</span>
          {molds.map((mold, index) => (
            <div key={mold.id} className="flex flex-wrap items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-1">
              <span className="text-slate-500">模具 {index + 1}</span>
              <label>
                編號{' '}
                <input
                  aria-label={`模具 ${index + 1} 編號`}
                  maxLength={100}
                  value={mold.moldNo}
                  onChange={(event) =>
                    onUpdateMolds(molds.map((entry) => (entry.id === mold.id ? { ...entry, moldNo: event.target.value } : entry)))
                  }
                  className="w-28 rounded border border-slate-300 bg-white px-2 py-0.5 font-normal"
                />
              </label>
              <label>
                模穴{' '}
                <input
                  aria-label={`模具 ${index + 1} 模穴數`}
                  inputMode="numeric"
                  maxLength={100}
                  value={mold.moldCave}
                  onChange={(event) =>
                    onUpdateMolds(molds.map((entry) => (entry.id === mold.id ? { ...entry, moldCave: event.target.value } : entry)))
                  }
                  className="w-20 rounded border border-slate-300 bg-white px-2 py-0.5 font-normal"
                />
              </label>
              <button
                type="button"
                disabled={molds.length < 2 || draftUsesCurrentRevision}
                aria-label={`移除模具 ${index + 1}`}
                title={draftUsesCurrentRevision ? '此版次有填寫中的報告，請先完成或刪除報告再移除模具。' : undefined}
                onClick={() => onUpdateMolds(molds.filter((entry) => entry.id !== mold.id))}
                className="rounded px-1.5 text-red-700 hover:bg-red-50 disabled:opacity-30"
              >
                移除
              </button>
            </div>
          ))}
          {molds.length >= 20 && <span className="text-amber-700">最多可設定 20 副模具</span>}
          <button
            type="button"
            disabled={molds.length >= 20}
            onClick={() => onUpdateMolds([...molds, { id: crypto.randomUUID(), moldNo: '', moldCave: '' }])}
            className="rounded border border-blue-300 bg-white px-2 py-1 font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40"
          >
            ＋新增模具
          </button>
          <span className="text-slate-500">同一 FAI 案號若由兩副模具量測，請分別使用兩欄並各自選擇模具。</span>
        </div>
      )}
    </section>
  );
}
