'use client';

interface StandardConflictBannerProps {
  message: string;
  saving?: boolean;
  onBackupExcel?: () => void;
  onReloadStandard: () => void;
}

/**
 * 發生 409 標準版本衝突時提供一鍵匯出本機編輯與重新載入最新標準，避免未存資料在重整時流失。
 */
export function StandardConflictBanner({
  message,
  saving = false,
  onBackupExcel,
  onReloadStandard,
}: StandardConflictBannerProps) {
  return (
    <div
      role="alert"
      className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs text-red-900"
    >
      <span className="font-semibold">
        ⚠️ {message || '圖面標準已由另一頁更新。本頁修改尚未儲存，請先保留內容或重新載入最新標準。'}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {onBackupExcel && (
          <button
            type="button"
            onClick={onBackupExcel}
            className="rounded border border-amber-400 bg-white px-2 py-0.5 font-semibold text-amber-900 hover:bg-amber-50"
          >
            匯出本機規格備份 (.xlsx)
          </button>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={onReloadStandard}
          className="rounded bg-red-700 px-2.5 py-0.5 font-semibold text-white hover:bg-red-800 disabled:opacity-40"
        >
          重新載入最新標準
        </button>
      </div>
    </div>
  );
}
