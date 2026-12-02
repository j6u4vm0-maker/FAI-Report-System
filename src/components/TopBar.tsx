'use client';

import { PartSearchSelect } from '@/components/PartSearchSelect';
import { StandardConflictBanner } from '@/components/StandardConflictBanner';
import { TopBarMenu } from '@/components/TopBarMenu';
import { PPAP_ENABLED } from '@/lib/features';
import type { Part, Revision } from '@/types/fai';

interface TopBarProps {
  parts: Part[];
  currentPart: Part | null;
  currentRev: Revision | null;
  currentEcSymbolLabel: string;
  editingStandard: boolean;
  reportIdentity?: { partName: string; drawingNo: string; revisionCode: string; standardMissing?: boolean };
  canManageStandard: boolean;
  saving: boolean;
  savePending: boolean;
  saveError: string;
  saveConflict?: boolean;
  systemRelease?: string;
  hasActiveReport: boolean;
  reportSaving: boolean;
  reportUnsaved: boolean;
  reportReadOnly: boolean;
  onSelectPart: (partId: string) => void;
  onSelectRev: (revId: string) => void;
  onOpenNewPart: () => void;
  onOpenWordImport: () => void;
  onExportStandardWord: () => void;
  exportingStandardWord: boolean;
  onUpgradeRev: () => void;
  onOpenManageModal: () => void;
  onOpenEcModal?: () => void;
  onOpenToolModal: () => void;
  onOpenMetaModal: () => void;
  onOpenLanModal: () => void;
  onSaveNow: () => void;
  onBackupStandardExcel?: () => void;
  onReloadStandard?: () => void;
  onExport: (format: 'docx' | 'xlsx' | 'pdf') => void;
}

export function TopBar({
  parts,
  currentPart,
  currentRev,
  currentEcSymbolLabel,
  editingStandard,
  reportIdentity,
  canManageStandard,
  saving,
  savePending,
  saveError,
  saveConflict = false,
  systemRelease,
  hasActiveReport,
  reportSaving,
  reportUnsaved,
  reportReadOnly,
  onSelectPart,
  onSelectRev,
  onOpenNewPart,
  onOpenWordImport,
  onExportStandardWord,
  exportingStandardWord,
  onUpgradeRev,
  onOpenManageModal,
  onOpenEcModal,
  onOpenToolModal,
  onOpenMetaModal,
  onOpenLanModal,
  onSaveNow,
  onBackupStandardExcel,
  onReloadStandard,
  onExport,
}: TopBarProps) {
  return (
    <header className="z-20 shrink-0 border-b border-slate-200 bg-white px-3 py-1.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/kst_logo.jpg"
            alt="KST Logo"
            className="h-7 w-auto rounded object-contain"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <h1 className="text-sm font-extrabold text-slate-900">
            FAI 首件與設變尺寸量測報告系統
          </h1>
          {systemRelease && (
            <span
              title={`目前運行系統版本：${systemRelease}`}
              className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
            >
              {systemRelease}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="font-semibold text-slate-700">📦 品名：</label>
          <PartSearchSelect
            parts={parts}
            currentPart={currentPart}
            onSelectPart={onSelectPart}
          />
          {canManageStandard && <TopBarMenu label="品名／標準" actions={[
            { label: '＋ 新增品名', onSelect: onOpenNewPart, tone: 'primary' },
            { label: '匯入圖面檢驗標準（Word）', onSelect: onOpenWordImport },
            { label: exportingStandardWord ? '正在匯出圖面標準…' : '匯出圖面標準（Word）', onSelect: onExportStandardWord,
              disabled: !currentPart || !currentRev || exportingStandardWord },
          ]} />}

          <label className="ml-1 font-semibold text-slate-700">🗂️ 版次：</label>
          <select
            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
            value={currentRev?.id ?? ''}
            onChange={(e) => onSelectRev(e.target.value)}
          >
            {reportIdentity?.standardMissing && <option value="" disabled>原版次已移除</option>}
            {(currentPart?.revisions || []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.revCode} ({r.revDate || '-'})
              </option>
            ))}
          </select>
          {canManageStandard && !reportIdentity?.standardMissing && <TopBarMenu label="版次管理" actions={[
            { label: '🚀 版本進版', onSelect: onUpgradeRev, tone: 'primary' },
            { label: '品名／版次管理', onSelect: onOpenManageModal },
          ]} />}

          <TopBarMenu label="設定" actions={[
            ...(editingStandard && onOpenEcModal ? [{ label: '🔺 設變符號設定', onSelect: onOpenEcModal, tone: 'danger' as const }] : []),
            ...(editingStandard ? [{ label: '🛠️ 工具代號與位數設定', onSelect: onOpenToolModal }] : [{ label: '📋 案號／儀器設定', onSelect: onOpenMetaModal, disabled: !hasActiveReport || reportReadOnly }]),
          ]} />

          <TopBarMenu label="其他功能" actions={[
            { label: 'FAI／FAA 尺寸判定工具', href: '/fai-faa', tone: 'primary' },
            ...(PPAP_ENABLED ? [{ label: 'PPAP 報告', href: `/ppap?partId=${encodeURIComponent(currentPart?.id ?? '')}` }] : []),
            { label: '🌐 內網共用網址', onSelect: onOpenLanModal },
          ]} />

          <TopBarMenu label="報告匯出" actions={[
            ...(!editingStandard ? [
              { label: '匯出 Word 報告', onSelect: () => onExport('docx'), disabled: !hasActiveReport, tone: 'primary' as const },
              { label: '匯出 Excel 報告', onSelect: () => onExport('xlsx'), disabled: !hasActiveReport },
            ] : []),
            { label: '匯出 PDF 球標圖面', onSelect: () => onExport('pdf'), disabled: !editingStandard && !hasActiveReport },
          ]} />
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600">
          <span>
            品名：<strong className="text-slate-900">{(reportIdentity?.partName ?? currentPart?.partName) || '-'}</strong>
          </span>
          <span>
            圖號：<strong className="text-slate-900">{(reportIdentity?.drawingNo ?? currentPart?.drawingNo) || '-'}</strong>
          </span>
          {reportIdentity && <span>版次：<strong className="text-slate-900">{reportIdentity.revisionCode}</strong></span>}
          <span className={`rounded px-2 py-0.5 font-bold ${currentEcSymbolLabel ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
            本次設變：{currentEcSymbolLabel || '無'}
          </span>
          <span role="status" className={`text-xs ${editingStandard && saveError ? 'text-red-700' : (editingStandard ? savePending : reportUnsaved) ? 'text-amber-700' : 'text-emerald-700'}`}>
            {editingStandard
              ? (saving ? '⏳ 標準儲存中…' : saveError || (savePending ? '標準有未儲存資料' : '✓ SQLite 已同步'))
              : reportSaving ? '⏳ 報告儲存中…' : reportUnsaved ? '報告有未儲存資料' : hasActiveReport ? '✓ 報告已儲存' : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onSaveNow}
            disabled={(!editingStandard && (!hasActiveReport || reportReadOnly)) || (editingStandard && saveConflict)}
            className="rounded bg-slate-800 px-2.5 py-1 font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
          >
            💾 儲存資料
          </button>
        </div>
      </div>

      {editingStandard && saveConflict && onReloadStandard && (
        <StandardConflictBanner
          message={saveError}
          saving={saving}
          onBackupExcel={onBackupStandardExcel}
          onReloadStandard={onReloadStandard}
        />
      )}
    </header>
  );
}
