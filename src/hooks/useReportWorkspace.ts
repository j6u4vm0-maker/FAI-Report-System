'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SAMPLE_COUNT, parseMoldCaveCount } from '@/lib/batchSamples';
import { computeMeasurementsDelta, countEditedMeasurementSlots } from '@/lib/reportDelta';
import { getReportRevision, moldsForRevision, readReportMeasurements } from '@/lib/reportRecords';
import { mergeMeasurements, ReportRequestError, requestReport as requestAt, reportRequest } from '@/lib/reportClient';
import type { ResumePreview } from '@/lib/reportClient';
import type { FaiHistoryEntry, MeasurementReport, ReportSummary, Revision, ReportMeasurements } from '@/types/fai';

const MAX_UNDO_STEPS = 25;
const UNDO_COALESCE_MS = 700;

type Draft = {
  measurements: ReportMeasurements;
  baseline: ReportMeasurements;
  reportBase: MeasurementReport;
  version: number;
  standardMissing?: boolean;
  edits: number;
  savedEdits: number;
};

export function useReportWorkspace(revisionId: string | undefined, showToast: (message: string) => void, pauseRefresh = false) {
  const requestReport = useCallback(<T,>(suffix = '', options?: RequestInit) => requestAt<T>(suffix, options), []);
  const [summaries, setSummaries] = useState<ReportSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [error, setError] = useState('');
  const [selection, setSelection] = useState<{ id: string; context: string | undefined }>();
  const [cache, setCache] = useState<Record<string, MeasurementReport>>({});
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [, setHistoryTick] = useState(0);
  const drafts = useRef(new Map<string, Draft>());
  const undoStacks = useRef(new Map<string, ReportMeasurements[]>());
  const redoStacks = useRef(new Map<string, ReportMeasurements[]>());
  const lastUndoMeta = useRef<{ id: string; ts: number } | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const chains = useRef(new Map<string, Promise<boolean>>());
  const fetching = useRef(new Set<string>());
  const blocked = useRef(false);
  const deletedIds = useRef(new Set<string>());
  const activeId = selection?.context === revisionId ? selection?.id
    : summaries.find((entry) => entry.revisionId === revisionId)?.id;
  const activeReport = activeId ? cache[activeId] : undefined;
  const activeReportRef = useRef(activeReport);
  activeReportRef.current = activeReport;

  const acceptReport = useCallback((report: MeasurementReport): void => {
    if (deletedIds.current.has(report.id)) return;
    const draft = drafts.current.get(report.id);
    if (draft && report.version < draft.version) return;
    let measurements = report.measurements;
    if (draft && draft.edits !== draft.savedEdits) {
      measurements = mergeMeasurements(draft.baseline, draft.measurements, report.measurements);
      draft.measurements = measurements;
      draft.baseline = report.measurements;
      draft.reportBase = report;
      draft.version = report.version;
      draft.standardMissing = report.standardMissing;
    } else {
      drafts.current.set(report.id, {
        measurements,
        baseline: measurements,
        reportBase: report,
        version: report.version,
        standardMissing: report.standardMissing,
        edits: 0,
        savedEdits: 0,
      });
    }
    setCache((previous) => ({ ...previous, [report.id]: { ...report, measurements } }));
    setSummaries((entries) => entries.map((entry) => entry.id === report.id ? report : entry));
  }, []);

  const refreshSummaries = useCallback(async (): Promise<void> => {
    setListLoading(true);
    try {
      const entries = await requestReport<ReportSummary[]>();
      setSummaries(entries.filter((entry) => !deletedIds.current.has(entry.id)));
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '無法讀取報告清單');
    } finally {
      setListLoading(false);
    }
  }, [requestReport]);

  const refreshReport = useCallback(async (id: string): Promise<void> => {
    if (fetching.current.has(id) || chains.current.has(id) || blocked.current) return;
    fetching.current.add(id);
    try {
      const report = await requestReport<MeasurementReport>('?id=' + encodeURIComponent(id));
      const cached = drafts.current.get(id);
      if (!chains.current.has(id) && !blocked.current && (!cached || cached.version < report.version
        || (cached.version === report.version && cached.standardMissing !== report.standardMissing))) acceptReport(report);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '無法讀取報告');
    } finally {
      fetching.current.delete(id);
    }
  }, [acceptReport, requestReport]);

  useEffect(() => { void refreshSummaries(); }, [refreshSummaries]);
  useEffect(() => {
    if (!activeId || pauseRefresh) return;
    void refreshReport(activeId);
    const timer = setInterval(() => { if (!document.hidden && !pauseRefresh) void refreshReport(activeId); }, 5000);
    const focus = (): void => { if (!pauseRefresh) void refreshReport(activeId); };
    window.addEventListener('focus', focus);
    return () => { clearInterval(timer); window.removeEventListener('focus', focus); };
  }, [activeId, refreshReport, pauseRefresh]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent): void => {
      if (![...drafts.current.values()].some((draft) => draft.edits !== draft.savedEdits)) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const saveReport = useCallback((id: string, silent = false): Promise<boolean> => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    const previous = chains.current.get(id) ?? Promise.resolve(true);
    const task = previous.then(async (): Promise<boolean> => {
      const draft = drafts.current.get(id);
      if (!draft) return false;
      if (draft.edits === draft.savedEdits) return true;
      setSavingIds((ids) => [...ids, id]);
      try {
        for (let attempt = 0; ; attempt++) {
          // 正常儲存直接使用本地已知版本號與基準，發生 409 版本衝突才重新抓取遠端資料合併。
          const isRetry = attempt > 0;
          const remote = isRetry
            ? await requestReport<MeasurementReport>('?id=' + encodeURIComponent(id))
            : draft.reportBase;
          if (remote.status !== 'draft' || remote.standardMissing) {
            throw new Error('報告目前僅供查看。本頁輸入仍保留，請先記下內容。');
          }
          const localAtWrite = draft.measurements;
          const measurements = isRetry
            ? mergeMeasurements(draft.baseline, localAtWrite, remote.measurements)
            : localAtWrite;
          const delta = !isRetry ? computeMeasurementsDelta(draft.baseline, localAtWrite) : undefined;
          if (delta && !delta.batches && !delta.toolCodesByBatch && !delta.samplesByItem && delta.moldCave === undefined) {
            draft.savedEdits = draft.edits;
            setError('');
            return true;
          }
          const targetVersion = isRetry ? remote.version : draft.version;
          const edits = draft.edits;
          let saved: { version: number };
          try {
            saved = await requestReport(
              '',
              reportRequest('PATCH', delta ? { id, version: targetVersion, delta } : { id, version: targetVersion, measurements })
            );
          } catch (caught) {
            if (caught instanceof ReportRequestError && caught.status === 409 && attempt < 2) continue;
            throw caught;
          }
          draft.measurements = mergeMeasurements(localAtWrite, draft.measurements, measurements);
          draft.baseline = measurements;
          draft.savedEdits = edits;
          draft.version = saved.version;
          acceptReport({ ...remote, version: saved.version, measurements });
          setError('');
          if (draft.edits !== draft.savedEdits && !timers.current.has(id)) {
            timers.current.set(id, setTimeout(() => void saveReport(id, true), 450));
          }
          if (!silent) showToast('✓ 報告已儲存');
          return true;
        }
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : '報告儲存失敗';
        setError(message);
        showToast('❌ ' + message);
        return false;
      } finally {
        setSavingIds((ids) => ids.filter((entry) => entry !== id));
      }
    });
    chains.current.set(id, task);
    void task.then(() => { if (chains.current.get(id) === task) chains.current.delete(id); });
    return task;
  }, [acceptReport, showToast, requestReport]);

  const updateReport = useCallback((updater: (revision: Revision) => Revision): boolean => {
    const current = activeReportRef.current;
    if (!current || current.status !== 'draft' || current.standardMissing || blocked.current) return false;
    const id = current.id;
    const draft = drafts.current.get(id);
    if (!draft) return false;
    const updated = updater(getReportRevision({ ...current, measurements: draft.measurements }));
    const revMolds = moldsForRevision(updated);
    updated.batches = updated.batches.map((batch, index) => {
      if (batch.batchNo.trim() && !draft.measurements.batches[index]?.batchNo.trim() && batch.sampleCount === undefined) {
        const selectedMold = revMolds.find((m) => m.id === batch.moldId) ?? revMolds[0];
        const cavityCount = parseMoldCaveCount(selectedMold?.moldCave);
        return { ...batch, sampleCount: cavityCount ?? DEFAULT_SAMPLE_COUNT };
      }
      return batch;
    });
    const next = readReportMeasurements(updated);
    const nextMeasurements: ReportMeasurements = {
      ...next,
      samplesByItem: { ...draft.measurements.samplesByItem, ...next.samplesByItem },
    };
    const changedSlots = countEditedMeasurementSlots(draft.measurements, nextMeasurements);
    if (changedSlots > 0) {
      const now = Date.now();
      const stack = undoStacks.current.get(id) ?? [];
      const shouldCoalesce =
        changedSlots === 1 &&
        lastUndoMeta.current?.id === id &&
        now - lastUndoMeta.current.ts < UNDO_COALESCE_MS &&
        stack.length > 0;
      if (!shouldCoalesce) {
        stack.push(draft.measurements);
        if (stack.length > MAX_UNDO_STEPS) stack.shift();
        undoStacks.current.set(id, stack);
      }
      lastUndoMeta.current = { id, ts: now };
      redoStacks.current.set(id, []);
      setHistoryTick((t) => t + 1);
    }
    draft.measurements = nextMeasurements;
    draft.edits++;
    const measurements = draft.measurements;
    setCache((previous) => ({ ...previous, [id]: { ...previous[id], measurements } }));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.set(id, setTimeout(() => void saveReport(id, true), 450));
    return true;
  }, [saveReport]);

  const applyHistorySnapshot = useCallback((direction: 'undo' | 'redo'): boolean => {
    const current = activeReportRef.current;
    if (!current || current.status !== 'draft' || current.standardMissing || blocked.current) return false;
    const id = current.id;
    const draft = drafts.current.get(id);
    if (!draft) return false;
    const sourceMap = direction === 'undo' ? undoStacks.current : redoStacks.current;
    const targetMap = direction === 'undo' ? redoStacks.current : undoStacks.current;
    const source = sourceMap.get(id);
    if (!source || source.length === 0) return false;
    const snapshot = source.pop()!;
    const dest = targetMap.get(id) ?? [];
    dest.push(draft.measurements);
    if (dest.length > MAX_UNDO_STEPS) dest.shift();
    targetMap.set(id, dest);
    lastUndoMeta.current = null;
    draft.measurements = snapshot;
    draft.edits++;
    setCache((previous) => ({ ...previous, [id]: { ...previous[id], measurements: snapshot } }));
    setHistoryTick((t) => t + 1);
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.set(id, setTimeout(() => void saveReport(id, true), 450));
    showToast(direction === 'undo' ? '↶ 已復原上一步量測修改' : '↷ 已重做量測修改');
    return true;
  }, [saveReport, showToast]);

  const undoReport = useCallback(() => applyHistorySnapshot('undo'), [applyHistorySnapshot]);
  const redoReport = useCallback(() => applyHistorySnapshot('redo'), [applyHistorySnapshot]);

  const flushReports = async (): Promise<boolean> => {
    for (const id of drafts.current.keys()) if (!await saveReport(id, true)) return false;
    return true;
  };

  const refresh = async (): Promise<void> => {
    await refreshSummaries();
    if (activeId) await refreshReport(activeId);
  };

  const acceptCreatedReport = (report: MeasurementReport): void => {
    acceptReport(report);
    setSummaries((entries) => [report, ...entries.filter((entry) => entry.id !== report.id)]);
    setSelection({ id: report.id, context: report.revisionId });
  };
  const createReport = async (partId: string, context: string, name: string): Promise<boolean> => {
    try {
      const report = await requestReport<MeasurementReport>('', reportRequest('POST', { partId, revisionId: context, name }));
      acceptCreatedReport(report);
      return true;
    } catch (caught) {
      showToast('❌ ' + (caught instanceof Error ? caught.message : '無法建立報告'));
      return false;
    }
  };

  const changeState = async (action: 'complete' | 'resume' | 'confirm' | 'reopen', itemIds?: string[], preview?: ResumePreview): Promise<boolean> => {
    if (!activeId || activeReport?.standardMissing || blocked.current) return false;
    blocked.current = true;
    setBusy(true);
    try {
      if (action !== 'resume' && action !== 'reopen' && !await saveReport(activeId, true)) return false;
      const remote = await requestReport<MeasurementReport>('?id=' + encodeURIComponent(activeId));
      if (action !== 'resume' && action !== 'reopen' && JSON.stringify(remote.snapshot) !== JSON.stringify(activeReport?.snapshot)) {
        acceptReport(remote);
        throw new Error('標準已同步更新，請查看最新內容後再確認。');
      }
      const report = await requestReport<MeasurementReport>('/state', reportRequest('POST', {
        id: activeId, version: preview?.version ?? remote.version, action, itemIds, standardToken: preview?.standardToken,
      }));
      acceptReport(report);
      setError('');
      showToast(
        action === 'complete'
          ? '✓ 報告已完成'
          : action === 'reopen'
            ? '✓ 已重新開啟編輯，修改完請記得再次完成報告'
            : action === 'resume'
              ? '✓ 已同步標準並繼續填寫'
              : '✓ 已確認標準變更'
      );
      return true;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '操作失敗';
      setError(message);
      showToast('❌ ' + message);
      return false;
    } finally {
      blocked.current = false;
      setBusy(false);
    }
  };

  const previewResume = async (): Promise<ResumePreview> => {
    if (!activeId) throw new Error('請選擇報告');
    return requestReport<ResumePreview>('/state?id=' + encodeURIComponent(activeId));
  };

  const saveHistory = async (history: FaiHistoryEntry[], notes: string, deletedIds: string[]): Promise<boolean> => {
    if (!activeReport || activeReport.status !== 'draft' || activeReport.standardMissing) return false;
    try {
      if (!await saveReport(activeReport.id, true)) return false;
      const latest = await requestReport<MeasurementReport>('?id=' + encodeURIComponent(activeReport.id));
      const result = await requestReport<{ version: number; snapshot: MeasurementReport['snapshot'] }>('/history', reportRequest('PATCH', {
        id: activeReport.id, version: latest.version, history, notes, deletedIds,
      }));
      acceptReport({ ...latest, version: result.version, snapshot: result.snapshot });
      showToast('✓ 品名履歷已儲存');
      return true;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '履歷儲存失敗';
      setError(message);
      showToast('❌ ' + message);
      return false;
    }
  };
  const renameReport = async (id: string, version: number, name: string): Promise<boolean> => {
    if (blocked.current) return false;
    blocked.current = true;
    setBusy(true);
    try {
      if (drafts.current.has(id) && !await saveReport(id, true)) return false;
      const latestVersion = drafts.current.get(id)?.version ?? version;
      acceptReport(await requestReport<MeasurementReport>('/name', reportRequest('PATCH', { id, version: latestVersion, name })));
      setError('');
      showToast('✓ 已修改報告名稱');
      return true;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '報告改名失敗';
      setError(message);
      showToast('❌ ' + message);
      return false;
    } finally {
      blocked.current = false;
      setBusy(false);
    }
  };
  const deleteReport = async (id: string, version: number): Promise<boolean> => {
    if (blocked.current) return false;
    blocked.current = true;
    setBusy(true);
    try {
      const pendingTimer = timers.current.get(id);
      if (pendingTimer) clearTimeout(pendingTimer);
      timers.current.delete(id);
      await chains.current.get(id);
      const latestVersion = drafts.current.get(id)?.version ?? version;
      await requestReport('', reportRequest('DELETE', { id, version: latestVersion }));
      deletedIds.current.add(id);
      const timer = timers.current.get(id);
      if (timer) clearTimeout(timer);
      timers.current.delete(id);
      drafts.current.delete(id);
      undoStacks.current.delete(id);
      redoStacks.current.delete(id);
      setCache((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      setSummaries((entries) => entries.filter((entry) => entry.id !== id));
      setSelection(undefined);
      setError('');
      showToast('✓ 已刪除報告');
      return true;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '刪除報告失敗';
      setError(message);
      showToast('❌ ' + message);
      return false;
    } finally {
      blocked.current = false;
      setBusy(false);
    }
  };
  const activeDraft = activeId ? drafts.current.get(activeId) : undefined;
  const canUndo = Boolean(activeId && activeReport?.status === 'draft' && (undoStacks.current.get(activeId)?.length ?? 0) > 0);
  const canRedo = Boolean(activeId && activeReport?.status === 'draft' && (redoStacks.current.get(activeId)?.length ?? 0) > 0);
  return {
    activeReport, activeId, summaries, busy,
    loading: listLoading || Boolean(activeId && !activeReport && !error),
    error,
    saving: Boolean(activeId && savingIds.includes(activeId)),
    unsaved: Boolean(activeDraft && activeDraft.edits !== activeDraft.savedEdits),
    canUndo, canRedo, undoReport, redoReport,
    retry: refresh, refresh, flushReports, changeState, previewResume, saveHistory,
    selectReport: (id: string, context: string | undefined = revisionId) => setSelection({ id, context }),
    resetSelection: () => setSelection(undefined),
    createReport, updateReport, saveReport, deleteReport, renameReport, acceptCreatedReport,
  };
}
