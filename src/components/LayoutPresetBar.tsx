'use client';

interface LayoutPresetBarProps {
  leftRatio: number;
  compactTop: boolean;
  onSelectRatio: (ratio: number) => void;
  onToggleCompactTop: () => void;
}

export function LayoutPresetBar({
  leftRatio,
  compactTop,
  onSelectRatio,
  onToggleCompactTop,
}: LayoutPresetBarProps) {
  const is46 = Math.abs(leftRatio - 0.4) < 0.03;
  const is55 = Math.abs(leftRatio - 0.5) < 0.03;
  const btnCls = (active: boolean) =>
    `rounded border px-2 py-0.5 text-[11px] font-semibold transition ${
      active
        ? 'border-blue-500 bg-blue-50 text-blue-800'
        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
    }`;

  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="畫面排版配置">
      <button type="button" onClick={() => onSelectRatio(0.4)} title="左圖 40% ／ 右表格 60%" className={btnCls(is46)}>
        4:6 看圖填表
      </button>
      <button type="button" onClick={() => onSelectRatio(0.5)} title="左圖 50% ／ 右表格 50%" className={btnCls(is55)}>
        1:1
      </button>
      <button
        type="button"
        onClick={onToggleCompactTop}
        title={compactTop ? '展開完整系統標題、報告管理與所有設定按鈕' : '收合上方選單，讓填寫視窗最大化'}
        className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
      >
        {compactTop ? '展開選單 ▾' : '精簡頂部 ▴'}
      </button>
    </div>
  );
}
