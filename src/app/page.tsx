'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CompactReportHeader } from '@/components/CompactReportHeader';
import { DrawingCanvas } from '@/components/DrawingCanvas';
import { EcSymbolsModal } from '@/components/EcSymbolsModal';
import { GeneralToleranceModal } from '@/components/GeneralToleranceModal';
import { LanShareModal } from '@/components/LanShareModal';
import { LayoutPresetBar } from '@/components/LayoutPresetBar';
import { NewPartModal } from '@/components/NewPartModal';
import { PartRevManageModal, type RevisionPatchInput } from '@/components/PartRevManageModal';
import { ReportMetaModal } from '@/components/ReportMetaModal';
import { ReportTable } from '@/components/ReportTable';
import { ReportWorkspaceBar } from '@/components/ReportWorkspaceBar';
import { ReportLifecycle } from '@/components/ReportLifecycle';
import { ReportHistoryEditor } from '@/components/ReportHistoryEditor';
import { ReportSearchModal } from '@/components/ReportSearchModal';
import { StandardStatusBar } from '@/components/StandardStatusBar';
import { ToolSettingsModal } from '@/components/ToolSettingsModal';
import { TopBar } from '@/components/TopBar';
import { WordFaiImportModal } from '@/components/WordFaiImportModal';
import { useFaiWorkspace } from '@/hooks/useFaiWorkspace';
import { useReportWorkspace } from '@/hooks/useReportWorkspace';
import { useWorkspaceLayout } from '@/hooks/useWorkspaceLayout';
import { BATCH_COLUMN_COUNT } from '@/lib/batchSamples';
import { clearRevisionMeasurements } from '@/lib/clearMeasurements';
import { applyEcBatchToItems, applyEcSymbolsConfigToRevision, getCurrentEcSymbolLabel } from '@/lib/ecSymbolUtils';
import { getReportRevision, moldsForRevision, toolCatalogIssue } from '@/lib/reportRecords';
import { generalToleranceCatalogIssue } from '@/lib/generalToleranceCatalog';
import { standardItemIssues } from '@/lib/reportLayout';
import type { DimensionItem, MoldRecord, Revision } from '@/types/fai';
import {
  applyGeneralTolPresetsToDb,
  applyToolsConfigToDb,
  buildNewPart,
  buildUpgradedRevision,
  deletePartFromDb,
  deleteRevisionFromDb,
  exportFormattedReport,
  getRevisionNumber,
  resolveRevisionToolCodes,
  updatePartAndRevisionsInDb,
  type CreatePartInput,
} from '@/lib/partActions';

export default function FaiHomePage() {
  const {
    db, currentPart, currentRev, ecSymbols, isInitialRevision, selectedItemId, setSelectedItemId,
    loading, saving, savePending, saveError, saveConflict, isCurrentDb, error, toast, showToast, saveDb, updateCurrentRev,
    switchPart, setSelectedRevId, addBalloonItem, updateItemField,
    deleteItem, deleteItemsBatch, replaceRevisionItems, rotateCurrentDrawing, reloadDb,
  } = useFaiWorkspace();

  const [openNewPart, setOpenNewPart] = useState<boolean>(false);
  const [openWordImport, setOpenWordImport] = useState(false);
  const [exportingStandardWord, setExportingStandardWord] = useState(false);
  const [openManageModal, setOpenManageModal] = useState<boolean>(false);
  const [openEcModal, setOpenEcModal] = useState<boolean>(false);
  const [openToolModal, setOpenToolModal] = useState<boolean>(false);
  const [openMetaModal, setOpenMetaModal] = useState<boolean>(false);
  const [openGtModal, setOpenGtModal] = useState<boolean>(false);
  const [openLanModal, setOpenLanModal] = useState<boolean>(false);
  const [openReportSearch, setOpenReportSearch] = useState(false);
  const [openReportHistory, setOpenReportHistory] = useState(false);
  const [activeTab, setActiveTab] = useState<'standard' | 'report'>('report');
  const { prefs: layoutPrefs, setLeftRatio, toggleCompactTop, toggleLargeTable } = useWorkspaceLayout();
  const [completeTrigger, setCompleteTrigger] = useState<{ id: string; seq: number }>({ id: '', seq: 0 });
  const [reopenTrigger, setReopenTrigger] = useState<{ id: string; seq: number }>({ id: '', seq: 0 });
  const [scrollToRowSeq, setScrollToRowSeq] = useState(0);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const mainLayoutRef = useRef<HTMLElement | null>(null);
  const canManageStandard = db?.accessRole !== 'operator';
  const editingStandard = canManageStandard && activeTab === 'standard';
  const compactTop = editingStandard ? layoutPrefs.compactStandardTop : layoutPrefs.compactReportTop;
  const reports = useReportWorkspace(currentRev?.id, showToast, openMetaModal);
  const { activeReport, updateReport: updateActiveReport, canUndo, canRedo, undoReport, redoReport } = reports;
  const anyModalOpen =
    openNewPart || openWordImport || openManageModal || openEcModal || openToolModal ||
    openMetaModal || openGtModal || openLanModal || openReportSearch || openReportHistory;

  useEffect(() => {
    if (editingStandard || anyModalOpen) return;
    if (!activeReport || activeReport.status !== 'draft' || activeReport.standardMissing) return;
    const handleUndoRedoKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
      const targetEl = event.target as HTMLElement | null;
      if (targetEl?.closest('form[aria-label="報告改名"], form[aria-label="快速新增報告"]')) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        if (!canUndo) return;
        event.preventDefault();
        undoReport();
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        if (!canRedo) return;
        event.preventDefault();
        redoReport();
      }
    };
    window.addEventListener('keydown', handleUndoRedoKey);
    return () => window.removeEventListener('keydown', handleUndoRedoKey);
  }, [editingStandard, anyModalOpen, activeReport, canUndo, canRedo, undoReport, redoReport]);
  const historicalReport = !editingStandard && activeReport?.standardMissing === true;
  const reportReadOnly = activeReport?.status !== 'draft' || !!activeReport.standardMissing || reports.busy;
  const draftUsesCurrentRevision = Boolean(currentPart && currentRev && reports.summaries.some((summary) =>
    summary.partId === currentPart.id && summary.revisionId === currentRev.id && summary.status === 'draft'));
  const reportSnapshot = activeReport?.snapshot;
  const reportRev = useMemo(() => activeReport ? getReportRevision(activeReport) : null, [activeReport]);
  const reportDrawingRev = useMemo<Revision | null>(() => {
    if (!reportSnapshot) return null;
    const { revision } = reportSnapshot;
    return {
      ...revision,
      batches: [],
      toolCodesByBatch: {},
      items: revision.items.map((item) => ({ ...item, samples: [] })),
    };
  }, [reportSnapshot]);
  const displayedRev = editingStandard ? currentRev : reportRev;
  const canvasRev = editingStandard ? currentRev : reportDrawingRev;
  const displayedSymbols = editingStandard ? ecSymbols : reportRev?.ecSymbols ?? [];
  const selectItemFromDrawing = useCallback((itemId: string) => {
    setSelectedItemId(itemId);
    setScrollToRowSeq((n) => n + 1);
  }, [setSelectedItemId]);

  const handleStartSplitDrag = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDraggingSplit(true);
    const onMove = (moveEvent: MouseEvent) => {
      const rect = mainLayoutRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      setLeftRatio((moveEvent.clientX - rect.left) / rect.width);
    };
    const onUp = () => {
      setDraggingSplit(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [setLeftRatio]);
  const handleOpenEcModal = useCallback(() => setOpenEcModal(true), []);
  const canEditEc = Boolean(currentRev && (!isInitialRevision || ecSymbols.length > 0));
  const openEcSettings = canEditEc ? handleOpenEcModal : undefined;
  const handleReportUpdateItem = useCallback((itemId: string, patch: Partial<DimensionItem>) => {
    if (!patch.samples) return;
    updateActiveReport((rev) => ({
      ...rev,
      items: rev.items.map((item) => (item.id === itemId ? { ...item, samples: patch.samples ?? item.samples } : item)),
    }));
  }, [updateActiveReport]);
  const handleBalloonScaleChange = useCallback(
    (balloonScale: number) => updateCurrentRev((rev) => ({ ...rev, balloonScale }), { keepCompleted: true }),
    [updateCurrentRev]
  );
  const reportMolds = useMemo(
    () => (activeReport ? moldsForRevision(activeReport.snapshot.revision) : currentRev ? moldsForRevision(currentRev) : []),
    [activeReport, currentRev]
  );
  const tablePresets = useMemo(
    () => (editingStandard ? db?.settings.generalTolerancePresets ?? [] : reportSnapshot?.preset ? [reportSnapshot.preset] : []),
    [editingStandard, db?.settings.generalTolerancePresets, reportSnapshot]
  );
  const tableTools = useMemo(
    () => (editingStandard ? db?.settings.tools ?? [] : reportSnapshot?.tools ?? []),
    [editingStandard, db?.settings.tools, reportSnapshot]
  );
  const enabledToolCodes = useMemo(
    () => (currentRev ? resolveRevisionToolCodes(currentRev) : []),
    [currentRev]
  );
  const revisionReports = useMemo(
    () => (currentPart && currentRev
      ? reports.summaries.filter((entry) => entry.partId === currentPart.id && entry.revisionId === currentRev.id)
      : []),
    [currentPart, currentRev, reports.summaries]
  );

  const updateMolds = (nextMolds: MoldRecord[]) => updateCurrentRev((rev) => ({
    ...rev,
    molds: nextMolds,
    moldNo: nextMolds.map((mold) => mold.moldNo.trim()).filter(Boolean).join(' / '),
    moldCave: nextMolds.map((mold) => mold.moldCave.trim()).filter(Boolean).join(' / '),
  }));

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm font-semibold text-slate-600">
        ⏳ 正在從 SQLite 資料庫載入 FAI 量測報告系統...
      </div>
    );
  }

  if (error || !db) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="text-base font-bold text-red-600">❌ 載入失敗：{error || '未知錯誤'}</div>
        <button type="button" onClick={() => void reloadDb()} className="rounded bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
          重新載入
        </button>
      </div>
    );
  }

  const handleCreatePart = async (input: CreatePartInput, mode: 'fai' | 'ppap'): Promise<boolean> => {
    const existingPart = db.parts.find((part) => part.partName.trim().toLocaleUpperCase() === input.partName.trim().toLocaleUpperCase());
    if (existingPart) {
      if (mode === 'ppap') window.location.assign(`/ppap?partId=${encodeURIComponent(existingPart.id)}&start=1`);
      else showToast('⚠️ 此品名已存在，請選擇既有品名。');
      return false;
    }
    const newPart = buildNewPart(input, db.settings.defaultTool);
    const nextDb = { ...db, parts: [...db.parts, newPart] };
    if (!await saveDb(nextDb, true, true)) return false;
    switchPart(newPart.id, nextDb);
    reports.resetSelection();
    if (mode === 'ppap') window.location.assign(`/ppap?partId=${encodeURIComponent(newPart.id)}&start=1`);
    else { setActiveTab('standard'); showToast(`✓ 已切換至新建品名：${newPart.partName}`); }
    return true;
  };

  const handleSavePartRevManage = async (partPatch: { partName: string; drawingNo: string }, revPatches: RevisionPatchInput[]) => {
    if (!currentPart) return false;
    const nextDb = updatePartAndRevisionsInDb(db, currentPart.id, partPatch, revPatches);
    if (!await saveDb(nextDb, true, true)) return false;
    await reports.refresh();
    showToast('✓ 已更新品名、圖號與版本版次資訊');
    return true;
  };

  const handleDeleteRev = async (revId: string, revCode: string) => {
    if (!currentPart) return false;
    const res = deleteRevisionFromDb(db, currentPart.id, revId);
    if (!res) { showToast('⚠️ 該品名僅剩 1 個版次，無法刪除'); return false; }
    if (!await saveDb(res.nextDb, true, true)) return false;
    if (currentRev?.id === revId) setSelectedRevId(res.nextRevId);
    reports.resetSelection();
    setSelectedItemId(null);
    await reports.refresh();
    showToast(`🗑️ 已刪除版次：${revCode}`);
    return true;
  };

  const handleDeletePart = async () => {
    if (!currentPart) return false;
    const deletedName = currentPart.partName || currentPart.partNo;
    const res = deletePartFromDb(db, currentPart.id);
    if (!res) { showToast('⚠️ 系統至少需保留一筆品名資料'); return false; }
    if (!await saveDb(res.nextDb, true, true)) return false;
    switchPart(res.nextPartId, res.nextDb);
    reports.resetSelection();
    await reports.refresh();
    showToast(`🗑️ 已刪除品名：${deletedName}`);
    return true;
  };

  const handleBatchEc = (itemIds: string[], ecNum: string, mode: 'add' | 'remove') => {
    const idSet = new Set(itemIds);
    if (idSet.size === 0 || !ecNum) return;
    updateCurrentRev((rev) => ({
      ...rev,
      items: applyEcBatchToItems(rev.items, idSet, ecNum, mode, ecSymbols),
    }));
    showToast(
      mode === 'add'
        ? `✓ 已為 ${idSet.size} 筆項目標記設變 △${ecNum}`
        : `✓ 已為 ${idSet.size} 筆項目移除設變 △${ecNum}`
    );
  };

  const handleUpgradeRev = () => {
    if (!currentPart || !currentRev) return;
    const newRev = buildUpgradedRevision(currentPart, currentRev);
    const nextDb = {
      ...db,
      parts: db.parts.map((p) => (p.id === currentPart.id ? { ...p, activeRevisionId: newRev.id, revisions: [...p.revisions, newRev] } : p)),
    };
    void saveDb(nextDb, false);
    setSelectedRevId(newRev.id);
    reports.resetSelection();
    setActiveTab('standard');
    showToast(`🚀 已建立新版次 ${newRev.revCode}`);
  };

  const handleExport = async (format: 'docx' | 'xlsx' | 'pdf') => {
    if (!displayedRev) return;
    if (editingStandard && (saving || savePending) && !(await saveDb(db, true))) return;
    if (!editingStandard && reports.unsaved && !(await reports.flushReports())) return;
    const part = editingStandard ? currentPart : activeReport ? { ...activeReport.snapshot.part, revisions: [] } : null;
    if (!part) return;
    showToast(`⏳ 正在產生 ${format.toUpperCase()} ${format === 'pdf' ? '球標圖面' : '報告'}...`);
    try {
      await exportFormattedReport(format, db, part, displayedRev, !editingStandard && activeReport
        ? { id: activeReport.id, preset: activeReport.snapshot.preset, tools: activeReport.snapshot.tools,
            history: activeReport.snapshot.history, historyNotes: activeReport.snapshot.historyNotes,
            moldNo: activeReport.snapshot.moldNo, moldCave: activeReport.snapshot.moldCave,
            legacyJudgment: activeReport.status !== 'draft' && !activeReport.snapshot.judgmentVersion }
        : undefined);
      showToast(`✓ 已匯出 ${format.toUpperCase()} ${format === 'pdf' ? '球標圖面' : '報告'}`);
    } catch (err: unknown) {
      showToast(`❌ ${err instanceof Error ? err.message : '匯出失敗'}`);
    }
  };

  const handleExportStandardWord = async () => {
    if (!currentPart || !currentRev || exportingStandardWord) return;
    if ((saving || savePending) && !(await saveDb(db, true))) return;
    setExportingStandardWord(true);
    showToast('⏳ 正在依 007C 範本匯出圖面檢驗標準…');
    try {
      const response = await fetch('/api/fai-word/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partId: currentPart.id, revisionId: currentRev.id }),
      });
      if (!response.ok) throw new Error((await response.json()).error || 'Word 匯出失敗');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `FAI圖面檢驗標準_${currentPart.partName}_${currentRev.revCode}.docx`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('✓ 已匯出圖面檢驗標準 Word');
    } catch (error) {
      showToast('❌ ' + (error instanceof Error ? error.message : 'Word 匯出失敗'));
    } finally { setExportingStandardWord(false); }
  };

  const completeStandard = async (): Promise<void> => {
    if (!currentPart || !currentRev) return;
    const preset = db.settings.generalTolerancePresets.find((entry) => entry.id === currentRev.generalTolPresetId)
      ?? db.settings.generalTolerancePresets[0] ?? null;
    const incomplete = standardItemIssues(currentRev, preset, db.settings.tools);
    if (incomplete.length) {
      showToast(incomplete.slice(0, 3).join(' '));
      return;
    }
    const nextDb = {
      ...db,
      parts: db.parts.map((part) => part.id !== currentPart.id ? part : {
        ...part,
        revisions: part.revisions.map((rev) => rev.id === currentRev.id ? { ...rev, standardCompleted: true } : rev),
      }),
    };
    if (!await reports.flushReports()) return;
    if (!isCurrentDb(db)) {
      showToast('標準在確認期間變更，請重新確認內容後再完成。');
      return;
    }
    if (await saveDb(nextDb, true)) {
      await reports.refresh();
      showToast('✓ 標準已完成，同版次填寫中報告已同步');
    }
  };

  const handleExportDataExcel = async () => {
    if (!currentPart || !currentRev) return;
    try {
      const { exportRevisionDataToExcel } = await import('@/lib/excelExchange');
      await exportRevisionDataToExcel(currentPart, currentRev);
      showToast('✓ 已匯出含球標與尺寸公差之 Excel 資料檔');
    } catch (err: unknown) {
      showToast(`❌ ${err instanceof Error ? err.message : '匯出資料失敗'}`);
    }
  };

  const handleImportDataExcel = async (file: File) => {
    if (!currentPart || !currentRev) return;
    try {
      const { importItemsFromExcelFile } = await import('@/lib/excelExchange');
      const imported = await importItemsFromExcelFile(file, currentPart, currentRev);
      if (!isCurrentDb(db)) {
        showToast('匯入期間標準已有修改，請確認後重新匯入。');
        return;
      }
      if (isInitialRevision && imported.some((item) => item.ecNums.length > 0 || item.isChanged)) {
        showToast('⚠️ Excel 含有設變標記，請切換到進版後的版次再匯入');
        return;
      }
      const ids = new Set(imported.map((item) => item.id));
      const removed = currentRev.items.filter((item) => item.spec !== '外觀' && !ids.has(item.id));
      if (removed.length && !window.confirm(`有 ${removed.length} 個原尺寸無法對應。完成標準後，這些尺寸的舊量測值會保留在移除項次紀錄。確定匯入？`)) return;
      replaceRevisionItems(imported);
      showToast(`✓ 已成功匯入 ${imported.length} 筆球標與尺寸資料（已覆蓋目前版次）`);
    } catch (err: unknown) {
      showToast(`❌ ${err instanceof Error ? err.message : '匯入 Excel 失敗'}`);
    }
  };

  const handleReloadStandardAfterConflict = () => {
    if (
      savePending &&
      !window.confirm('確定放棄本機尚未同步的標準修改，重新載入伺服器最新標準？（建議先點「匯出本機規格備份 (.xlsx)」）')
    ) {
      return;
    }
    void reloadDb(currentPart && currentRev ? { partId: currentPart.id, revisionId: currentRev.id } : undefined);
  };

  const reportIdentity = !editingStandard && activeReport ? {
    partName: activeReport.snapshot.part.partName,
    drawingNo: activeReport.snapshot.part.drawingNo,
    revisionCode: activeReport.snapshot.revision.revCode,
    standardMissing: historicalReport,
  } : undefined;
  const activePartLabel = (reportIdentity?.partName ?? currentPart?.partName) || '-';
  const activeDrawingLabel = (reportIdentity?.drawingNo ?? currentPart?.drawingNo) || '-';
  const activeRevLabel = (reportIdentity?.revisionCode ?? currentRev?.revCode) || '-';
  const mainClassName = `flex min-h-0 flex-1 flex-col gap-2 p-2 lg:flex-row lg:gap-0${draggingSplit ? ' select-none' : ''}`;

  return (
    <div className="min-h-screen bg-slate-100 lg:flex lg:h-screen lg:flex-col lg:overflow-hidden">
      {compactTop ? (
        <CompactReportHeader
          canManageStandard={canManageStandard}
          editingStandard={editingStandard}
          partName={activePartLabel}
          drawingNo={activeDrawingLabel}
          revisionCode={activeRevLabel}
          ecSymbolLabel={getCurrentEcSymbolLabel(displayedSymbols)}
          activeReport={activeReport}
          revisionReports={historicalReport ? [] : revisionReports}
          canQuickCreate={!historicalReport && Boolean(currentRev?.standardCompleted)}
          busy={reports.busy}
          saving={editingStandard ? saving : reports.saving}
          unsaved={editingStandard ? savePending : reports.unsaved}
          hasError={editingStandard ? saveError : ''}
          saveConflict={editingStandard && saveConflict}
          systemRelease={db.systemRelease}
          readOnly={reportReadOnly}
          leftRatio={layoutPrefs.leftRatio}
          onSwitchTab={setActiveTab}
          onSelectReport={(reportId) => {
            if (reports.unsaved) void reports.flushReports();
            reports.selectReport(reportId, currentRev?.id);
            setSelectedItemId(null);
          }}
          onQuickCreate={async (name) => {
            if (!currentPart || !currentRev?.standardCompleted) return false;
            if ((saving || savePending) && !(await saveDb(db, true))) return false;
            if (reports.unsaved && !(await reports.flushReports())) return false;
            const created = await reports.createReport(currentPart.id, currentRev.id, name);
            if (created) showToast('✓ 已建立新報告，可以開始填寫');
            return created;
          }}
          onSearchReports={() => setOpenReportSearch(true)}
          onRequestComplete={() => activeReport && setCompleteTrigger((prev) => ({ id: activeReport.id, seq: prev.seq + 1 }))}
          onRequestReopen={() => activeReport && setReopenTrigger((prev) => ({ id: activeReport.id, seq: prev.seq + 1 }))}
          onSaveNow={() => { if (editingStandard) void saveDb(db, false); else if (activeReport) void reports.saveReport(activeReport.id); }}
          onBackupStandardExcel={() => void handleExportDataExcel()}
          onReloadStandard={handleReloadStandardAfterConflict}
          onExport={(fmt) => void handleExport(fmt)}
          onSelectRatio={setLeftRatio}
          onToggleCompactTop={() => toggleCompactTop(editingStandard)}
        />
      ) : (
        <>
          <TopBar
            parts={db.parts} currentPart={historicalReport ? null : currentPart} currentRev={historicalReport ? null : currentRev}
            reportIdentity={reportIdentity}
            saving={saving} savePending={savePending} saveError={saveError} saveConflict={saveConflict}
            systemRelease={db.systemRelease}
            editingStandard={editingStandard}
            canManageStandard={canManageStandard}
            reportSaving={reports.saving} reportUnsaved={reports.unsaved} hasActiveReport={Boolean(activeReport)}
            reportReadOnly={reportReadOnly}
            currentEcSymbolLabel={getCurrentEcSymbolLabel(displayedSymbols)}
            onSelectPart={(partId) => { switchPart(partId); reports.resetSelection(); }}
            onSelectRev={(revId) => { setSelectedRevId(revId); setSelectedItemId(null); reports.resetSelection(); }}
            onOpenNewPart={() => setOpenNewPart(true)} onUpgradeRev={handleUpgradeRev}
            onOpenWordImport={() => {
              void (async () => {
                if ((saving || savePending) && !(await saveDb(db, true))) return;
                if (reports.unsaved && !(await reports.flushReports())) return;
                setOpenWordImport(true);
              })();
            }}
            onExportStandardWord={() => void handleExportStandardWord()} exportingStandardWord={exportingStandardWord}
            onOpenManageModal={() => setOpenManageModal(true)} onOpenEcModal={openEcSettings}
            onOpenToolModal={() => setOpenToolModal(true)} onOpenMetaModal={() => setOpenMetaModal(true)}
            onOpenLanModal={() => setOpenLanModal(true)}
            onSaveNow={() => { if (editingStandard) void saveDb(db, false); else if (activeReport) void reports.saveReport(activeReport.id); }}
            onBackupStandardExcel={() => void handleExportDataExcel()}
            onReloadStandard={handleReloadStandardAfterConflict}
            onExport={(fmt) => void handleExport(fmt)}
          />

          <nav aria-label="FAI 工作分頁" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 pt-1.5">
            <div className="flex flex-wrap gap-1">
              {canManageStandard && <button type="button" aria-pressed={editingStandard} onClick={() => setActiveTab('standard')} className="rounded-t border border-transparent px-3 py-1.5 text-sm font-semibold text-slate-600 aria-pressed:border-slate-200 aria-pressed:bg-slate-100 aria-pressed:text-blue-700">
                圖面檢驗標準
              </button>}
              <button type="button" aria-pressed={!editingStandard} onClick={() => setActiveTab('report')} className="rounded-t border border-transparent px-3 py-1.5 text-sm font-semibold text-slate-600 aria-pressed:border-slate-200 aria-pressed:bg-slate-100 aria-pressed:text-blue-700">
                實際報告填寫
              </button>
            </div>
            <div className="pb-1">
              <LayoutPresetBar
                leftRatio={layoutPrefs.leftRatio}
                compactTop={false}
                onSelectRatio={setLeftRatio}
                onToggleCompactTop={() => toggleCompactTop(editingStandard)}
              />
            </div>
          </nav>
          {editingStandard ? (
            <StandardStatusBar
              currentRev={currentRev}
              savePending={savePending}
              saving={saving}
              draftUsesCurrentRevision={draftUsesCurrentRevision}
              onUpdateMolds={updateMolds}
              onCompleteStandard={() => void completeStandard()}
            />
          ) : (
            <ReportWorkspaceBar
              busy={reports.busy}
              revisionReports={historicalReport ? [] : revisionReports}
              canQuickCreate={!historicalReport && Boolean(currentRev?.standardCompleted)}
              createContextLabel={currentPart && currentRev ? `${currentPart.partName} · ${currentRev.revCode}` : ''}
              onSelectReport={(reportId) => {
                if (reports.unsaved) void reports.flushReports();
                reports.selectReport(reportId, currentRev?.id);
                setSelectedItemId(null);
              }}
              onQuickCreate={async (name) => {
                if (!currentPart || !currentRev?.standardCompleted) return false;
                if ((saving || savePending) && !(await saveDb(db, true))) return false;
                if (reports.unsaved && !(await reports.flushReports())) return false;
                const created = await reports.createReport(currentPart.id, currentRev.id, name);
                if (created) showToast('✓ 已建立新報告，可以開始填寫');
                return created;
              }}
              onDelete={reports.deleteReport}
              onRename={reports.renameReport}
              onSearch={() => setOpenReportSearch(true)}
              onOpenHistory={() => setOpenReportHistory(true)}
              activeReport={activeReport}
            />
          )}
        </>
      )}
      {!editingStandard && activeReport && (
        <ReportLifecycle
          key={activeReport.id} report={activeReport} busy={reports.busy}
          compact={compactTop}
          completeTrigger={completeTrigger.id === activeReport.id ? completeTrigger.seq : 0}
          reopenTrigger={reopenTrigger.id === activeReport.id ? reopenTrigger.seq : 0}
          error={reports.error} onRefresh={reports.refresh} onPreview={reports.previewResume}
          onAction={reports.changeState}
        />
      )}
      {!editingStandard && !displayedRev ? (
        <section className="p-6 text-center text-sm text-slate-600">
          {reports.error ? (
            <>{reports.error} <button type="button" className="font-bold text-blue-700 underline" onClick={reports.retry}>重新載入</button></>
          ) : reports.loading ? '正在載入報告…' : currentRev?.standardCompleted
            ? '這個版次尚無報告，請新增報告。' : '請先完成圖面檢驗標準，或從清單開啟既有報告。'}
        </section>
      ) : (
      <main
        ref={mainLayoutRef}
        style={{ '--left-pane-width': `${layoutPrefs.leftRatio * 100}%` } as React.CSSProperties}
        className={mainClassName}
      >
        <div className="flex w-full flex-col lg:h-full lg:w-[var(--left-pane-width)] lg:min-h-0 lg:shrink-0">
          <DrawingCanvas
            key={editingStandard ? currentRev?.id : activeReport?.id}
            editable={editingStandard}
            currentRev={canvasRev} selectedItemId={selectedItemId} onSelectItem={selectItemFromDrawing}
            onAddBalloon={(x, y) => {
              const selected = currentRev?.items.find((item) => item.id === selectedItemId);
              if (selected && selected.no > 1 && selected.x < 0 && selected.y < 0) updateItemField(selected.id, { x, y });
              else addBalloonItem(x, y);
            }}
            onMoveBalloon={(id, x, y) => updateItemField(id, { x, y })}
            onDeleteItem={deleteItem} onRotate={rotateCurrentDrawing}
            onBalloonScaleChange={handleBalloonScaleChange} onDrawingUploaded={(url) => updateCurrentRev((rev) => ({ ...rev, drawingUrl: url }))}
            onRemoveDrawing={async () => {
              if (!currentPart || !currentRev) return false;
              const next = { ...db, parts: db.parts.map((part) => part.id !== currentPart.id ? part : {
                ...part, revisions: part.revisions.map((revision) => revision.id !== currentRev.id ? revision : {
                  ...revision, drawingUrl: '', standardCompleted: false,
                }),
              }) };
              if (!await saveDb(next, true, true)) return false;
              setSelectedItemId(null);
              showToast('✓ 已移除本版次圖面，球標與尺寸設定已保留');
              return true;
            }}
            onToast={showToast}
          />
        </div>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖曳調整圖面與表格寬度比例，雙擊恢復 4:6"
          tabIndex={0}
          title="左右拖曳調整比例，雙擊恢復 4:6"
          onMouseDown={handleStartSplitDrag}
          onDoubleClick={() => setLeftRatio(0.4)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') { event.preventDefault(); setLeftRatio(layoutPrefs.leftRatio - 0.04); }
            if (event.key === 'ArrowRight') { event.preventDefault(); setLeftRatio(layoutPrefs.leftRatio + 0.04); }
          }}
          className="group hidden cursor-col-resize items-center justify-center lg:flex lg:w-2.5 lg:shrink-0 lg:select-none"
        >
          <div className={`h-16 w-1 rounded-full transition ${draggingSplit ? 'bg-blue-600' : 'bg-slate-300 group-hover:bg-blue-500'}`} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col lg:h-full lg:min-h-0">
          <ReportTable
            key={editingStandard ? currentRev?.id : activeReport?.id}
            editingStandard={editingStandard}
            readOnly={reportReadOnly}
            legacyJudgment={!editingStandard && activeReport?.status !== 'draft' && !activeReport?.snapshot.judgmentVersion}
            reportMolds={reportMolds}
            currentRev={displayedRev} presets={tablePresets}
            tools={tableTools} ecSymbols={displayedSymbols}
            selectedItemId={selectedItemId} onSelectItem={setSelectedItemId}
            largeView={layoutPrefs.largeTable}
            onToggleLargeView={toggleLargeTable}
            scrollToRowSeq={scrollToRowSeq}
            onChangeGeneralTol={(presetId) => updateCurrentRev((rev) => ({ ...rev, generalTolPresetId: presetId }))}
            onOpenGeneralTolModal={() => setOpenGtModal(true)}
            onUpdateReport={reports.updateReport}
            onUpdateBatch={(idx, patch) =>
              reports.updateReport((rev) => {
                const nextBatches = Array.from({ length: Math.max(BATCH_COLUMN_COUNT, rev.batches.length) }, (_, i) => ({
                  batchNo: rev.batches[i]?.batchNo || '',
                  date: rev.batches[i]?.date || '',
                  sampleCount: rev.batches[i]?.sampleCount,
                  moldId: rev.batches[i]?.moldId,
                }));
                nextBatches[idx] = { ...nextBatches[idx], ...patch };
                return { ...rev, batches: nextBatches };
              })
            }
            onUpdateItem={editingStandard ? updateItemField : handleReportUpdateItem} onDeleteItem={deleteItem} onDeleteBatch={deleteItemsBatch}
            onBatchEc={handleBatchEc}
            onBatchKey={(itemIds, isKey) => {
              const idSet = new Set(itemIds);
              if (!idSet.size) return;
              updateCurrentRev((rev) => ({
                ...rev,
                items: rev.items.map((item) => idSet.has(item.id) ? { ...item, isKey } : item),
              }));
              showToast(isKey
                ? `✓ 已將 ${idSet.size} 筆項目設為重點尺寸`
                : `✓ 已取消 ${idSet.size} 筆項目的重點標示`);
            }}
            onClearMeasurements={(scope) => { reports.updateReport((rev) => clearRevisionMeasurements(rev, scope)); showToast(scope === 'all' ? '✓ 已清除全部 5 欄量測內容' : `✓ 已清除第 ${scope + 1} 欄量測內容`); }}
            onOpenEcModal={openEcSettings}
            onAddManualItem={() => addBalloonItem(50, 50)}
            onExportDataExcel={() => void handleExportDataExcel()}
            onImportDataExcel={(file) => void handleImportDataExcel(file)}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={undoReport}
            onRedo={redoReport}
          />
        </div>
      </main>
      )}

      {!editingStandard && openReportHistory && activeReport && <ReportHistoryEditor key={activeReport.id} report={activeReport} summaries={reports.summaries} onSave={reports.saveHistory} onClose={() => setOpenReportHistory(false)} />}
      <NewPartModal open={openNewPart} presets={db.settings.generalTolerancePresets} parts={db.parts} currentPartId={currentPart?.id} onClose={() => setOpenNewPart(false)} onCreate={handleCreatePart} onOpenPpap={(partId) => window.location.assign(`/ppap?partId=${encodeURIComponent(partId)}&start=1`)} onToast={showToast} />
      {openWordImport && <WordFaiImportModal db={db} onClose={() => setOpenWordImport(false)} onCreated={async (result) => {
        setOpenWordImport(false);
        reports.resetSelection();
        await reloadDb(result);
        setSelectedItemId(null);
        setActiveTab('standard');
        showToast(`✓ 已建立 ${result.partName}／${result.revisionCode} 的圖面檢驗標準`);
      }} />}
      {openReportSearch && <ReportSearchModal
        canCreate={!historicalReport && Boolean(currentRev?.standardCompleted)}
        createContext={currentPart && currentRev ? `${currentPart.partName} · ${currentRev.revCode}` : ''}
        onCreate={async (name) => {
          if (!currentPart || !currentRev?.standardCompleted) return false;
          if ((saving || savePending) && !(await saveDb(db, true))) return false;
          const created = await reports.createReport(currentPart.id, currentRev.id, name);
          if (created) showToast('✓ 已建立新報告，可以開始填寫');
          return created;
        }}
        onClose={() => setOpenReportSearch(false)}
        onOpen={(summary) => {
          if (reports.unsaved) void reports.flushReports();
          const part = db.parts.find((entry) => entry.id === summary.partId);
          const revision = part?.revisions.find((entry) => entry.id === summary.revisionId);
          if (part && revision) { switchPart(part.id); setSelectedRevId(revision.id); }
          reports.selectReport(summary.id, revision?.id ?? currentRev?.id);
          setSelectedItemId(null);
          setOpenReportSearch(false);
        }}
        onCreated={(report) => {
          switchPart(report.partId);
          setSelectedRevId(report.revisionId);
          reports.acceptCreatedReport(report);
          setSelectedItemId(null);
          setOpenReportSearch(false);
          showToast('✓ 已從舊報告建立新的填寫中報告');
        }}
      />}
      <PartRevManageModal
        open={openManageModal} currentPart={currentPart} totalPartsCount={db.parts.length}
        onClose={() => setOpenManageModal(false)} onSave={handleSavePartRevManage}
        onDeleteRev={handleDeleteRev} onDeletePart={handleDeletePart} onToast={showToast}
      />
      <EcSymbolsModal
        open={openEcModal && !!openEcSettings} initialSymbols={ecSymbols} onClose={() => setOpenEcModal(false)}
        onSave={(symbols) => {
          updateCurrentRev((rev) => applyEcSymbolsConfigToRevision(rev, symbols));
          showToast('✓ 已儲存設變符號設定');
        }}
      />
      <ReportMetaModal open={openMetaModal && !editingStandard && !reportReadOnly} currentRev={reportRev} tools={activeReport?.snapshot.tools ?? []} onClose={() => setOpenMetaModal(false)} onSave={(update) => {
        try {
          if (!activeReport || !reports.updateReport(update)) return false;
          void reports.saveReport(activeReport.id);
          return true;
        } catch (error) {
          showToast(`⚠️ ${error instanceof Error ? error.message : '案號和儀器資料處理失敗'}`);
          return false;
        }
      }} />
      <ToolSettingsModal
        open={openToolModal} tools={db.settings.tools} defaultTool={db.settings.defaultTool}
        enabledToolCodes={enabledToolCodes}
        onClose={() => setOpenToolModal(false)}
        onSave={async (nextTools, nextDefaultTool, enabledToolCodes) => {
          if (!currentPart || !currentRev) return false;
          const next = applyToolsConfigToDb(db, currentPart.id, currentRev.id, nextTools, nextDefaultTool, enabledToolCodes);
          const issue = toolCatalogIssue(db, next);
          if (issue) { showToast(`⚠️ ${issue}`); return false; }
          if (!await saveDb(next, true, true)) return false;
          showToast('✓ 已儲存工具代號與小數位數設定');
          return true;
        }}
      />
      <GeneralToleranceModal
        usedBy={Object.fromEntries(db.settings.generalTolerancePresets.map((preset) => [
          preset.id, db.parts.flatMap((part) => part.revisions.filter((revision) => revision.generalTolPresetId === preset.id)
            .map((revision) => `${part.partName}／${revision.revCode}`)),
        ]))}
        open={openGtModal} presets={db.settings.generalTolerancePresets}
        activePresetId={currentRev?.generalTolPresetId || ''} onClose={() => setOpenGtModal(false)}
        onSave={async (nextPresets, selectedId) => {
          if (!currentPart || !currentRev) return false;
          const next = applyGeneralTolPresetsToDb(db, currentPart.id, currentRev.id, nextPresets, selectedId);
          const issue = generalToleranceCatalogIssue(db, next);
          if (issue) { showToast(issue); return false; }
          if (!await saveDb(next, true, true)) return false;
          showToast('✓ 已更新一般公差規則並套用計算');
          return true;
        }}
      />
      <LanShareModal open={openLanModal} systemRelease={db.systemRelease} onClose={() => setOpenLanModal(false)} onToast={showToast} />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
