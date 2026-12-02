'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchDatabase, persistDatabase, persistRevision, StandardSaveError } from '@/lib/apiClient';
import { getRevisionNumber } from '@/lib/partActions';
import { ensureAppearanceFirstItem, isAppearanceItem } from '@/lib/reportLayout';
import { formatSampleByTool, round4 } from '@/lib/tolerance';
import type { DimensionItem, FaiDatabase, Part, Revision } from '@/types/fai';

function findSingleChangedRevision(prev: FaiDatabase | null, next: FaiDatabase): { partId: string; revision: Revision } | null {
  if (!prev || prev.settings !== next.settings || prev.parts.length !== next.parts.length) return null;
  let found: { partId: string; revision: Revision } | null = null;
  for (let i = 0; i < next.parts.length; i++) {
    const a = prev.parts[i];
    const b = next.parts[i];
    if (a === b) continue;
    if (
      a.id !== b.id || a.partNo !== b.partNo || a.partName !== b.partName ||
      a.drawingNo !== b.drawingNo || a.activeRevisionId !== b.activeRevisionId ||
      a.revisions.length !== b.revisions.length
    ) return null;
    for (let j = 0; j < b.revisions.length; j++) {
      const ra = a.revisions[j];
      const rb = b.revisions[j];
      if (ra === rb) continue;
      if (ra.id !== rb.id || found) return null;
      found = { partId: b.id, revision: rb };
    }
  }
  return found;
}

export function useFaiWorkspace() {
  const [db, setDb] = useState<FaiDatabase | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<string>('');
  const [selectedRevId, setSelectedRevId] = useState<string>('');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [savePending, setSavePending] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveConflict, setSaveConflict] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string>('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<FaiDatabase | null>(null);
  const saved = useRef<FaiDatabase | null>(null);
  const writeVersion = useRef<number | undefined>(undefined);
  const saveQueue = useRef(Promise.resolve(true));
  const conflict = useRef('');

  const stage = useCallback((nextDb: FaiDatabase) => {
    latest.current = nextDb;
    setDb(nextDb);
    setSavePending(latest.current !== saved.current);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  const loadInitialDb = useCallback(async (selection?: { partId: string; revisionId: string }) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDatabase();
      writeVersion.current = data.writeVersion;
      saved.current = data;
      conflict.current = '';
      setSaveError('');
      setSaveConflict(false);
      stage(data);
      const firstPart = data.parts.find((part) => part.id === selection?.partId) ?? data.parts[0] ?? null;
      if (firstPart) {
        setSelectedPartId(firstPart.id);
        const activeRev =
          firstPart.revisions.find((r) => r.id === selection?.revisionId) ||
          firstPart.revisions.find((r) => r.id === firstPart.activeRevisionId) ||
          firstPart.revisions[firstPart.revisions.length - 1];
        setSelectedRevId(activeRev?.id ?? '');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '載入資料庫失敗';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [stage]);

  useEffect(() => {
    void loadInitialDb();
  }, [loadInitialDb]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent): void => {
      if (latest.current === saved.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const currentPart: Part | null = useMemo(() => {
    if (!db) return null;
    return db.parts.find((p) => p.id === selectedPartId) ?? db.parts[0] ?? null;
  }, [db, selectedPartId]);

  const currentRev: Revision | null = useMemo(() => {
    if (!currentPart) return null;
    return (
      currentPart.revisions.find((r) => r.id === selectedRevId) ??
      currentPart.revisions[currentPart.revisions.length - 1] ??
      null
    );
  }, [currentPart, selectedRevId]);

  const saveDb = useCallback(
    async (nextDb: FaiDatabase, silent = false, waitForCommit = false) => {
      const before = latest.current;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (!waitForCommit) stage(nextDb);
      const task = saveQueue.current.then(async () => {
        if (saved.current === nextDb) return true;
        setSaving(true);
        try {
          if (waitForCommit && latest.current !== before) throw new Error('標準資料剛有變更，請重新確認後再操作。');
          if (conflict.current) throw new Error(conflict.current);
          if (writeVersion.current === undefined) throw new Error('請重新載入頁面以取得最新標準版本。');
          const single = findSingleChangedRevision(saved.current, nextDb);
          writeVersion.current = single
            ? await persistRevision(single.partId, single.revision, nextDb.storageVersion, writeVersion.current)
            : await persistDatabase(nextDb, writeVersion.current);
          saved.current = nextDb;
          if (waitForCommit) stage(nextDb);
          setSavePending(latest.current !== saved.current);
          setSaveError('');
          if (!silent && latest.current === nextDb) showToast('✓ 系統資料已儲存至 SQLite 資料庫');
          return true;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : '儲存失敗';
          if (err instanceof StandardSaveError && err.status === 409) {
            conflict.current = msg;
            setSaveConflict(true);
          }
          setSaveError(msg);
          if (!silent || !conflict.current) showToast(`❌ ${msg}`);
          return false;
        } finally {
          setSaving(false);
        }
      });
      saveQueue.current = task;
      return task;
    },
    [showToast, stage]
  );

  const updateCurrentRev = useCallback(
    (updater: (rev: Revision) => Revision, autoSaveOrOptions: boolean | { autoSave?: boolean; keepCompleted?: boolean } = true) => {
      const autoSave = typeof autoSaveOrOptions === 'boolean' ? autoSaveOrOptions : (autoSaveOrOptions.autoSave ?? true);
      const keepCompleted = typeof autoSaveOrOptions === 'object' && autoSaveOrOptions.keepCompleted === true;
      const current = latest.current;
      if (!current || !currentPart || !currentRev || !current.parts.find((part) => part.id === currentPart.id)?.revisions.some((rev) => rev.id === currentRev.id)) return;
      const nextDb: FaiDatabase = {
        ...current,
        parts: current.parts.map((p) =>
          p.id !== currentPart.id
            ? p
            : {
                ...p,
              revisions: p.revisions.map((r) => {
                if (r.id !== currentRev.id) return r;
                const nextRev = updater(r);
                return keepCompleted ? nextRev : { ...nextRev, standardCompleted: false };
              }),
              }
        ),
      };
      if (autoSave) {
        stage(nextDb);
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
          if (latest.current === nextDb) void saveDb(nextDb, true);
        }, 450);
      } else {
        stage(nextDb);
      }
    },
    [currentPart, currentRev, saveDb, stage]
  );

  const switchPart = useCallback(
    (partId: string, sourceDb?: FaiDatabase) => {
      const activeDb = sourceDb ?? db;
      if (!activeDb) return;
      const target = activeDb.parts.find((p) => p.id === partId);
      if (!target) return;
      setSelectedPartId(partId);
      const rev =
        target.revisions.find((r) => r.id === target.activeRevisionId) ??
        target.revisions[target.revisions.length - 1];
      setSelectedRevId(rev?.id ?? '');
      setSelectedItemId(null);
    },
    [db]
  );

  const addBalloonItem = useCallback(
    (xPct: number, yPct: number) => {
      if (!db || !currentRev) return;
      const baseItems = ensureAppearanceFirstItem(currentRev.items);
      const nextNo = baseItems.length + 1;
      const newItem: DimensionItem = {
        id: `it_${Date.now()}`,
        no: nextNo,
        x: round4(xPct),
        y: round4(yPct),
        spec: '',
        tool: db.settings.defaultTool || 'C',
        isKey: false,
        revSymbol: '',
        isChanged: false,
        samples: Array<string>(20).fill(''),
        ecNums: [],
      };
      updateCurrentRev((rev) => ({ ...rev, items: ensureAppearanceFirstItem([...rev.items, newItem]) }));
      setSelectedItemId(newItem.id);
      showToast(`✓ 已新增球標 #${nextNo}`);
    },
    [db, currentRev, updateCurrentRev, showToast]
  );

  const updateItemField = useCallback(
    (itemId: string, patch: Partial<DimensionItem>) => {
      if (!db || !currentRev) return;
      updateCurrentRev((rev) => ({
        ...rev,
        items: rev.items.map((it) => {
          if (it.id !== itemId) return it;
          const merged = { ...it, ...patch };
          if (patch.tool !== undefined) {
            merged.samples = merged.samples.map((s) =>
              s ? formatSampleByTool(s, merged.tool, db.settings.tools) : ''
            );
          }
          return merged;
        }),
      }));
    },
    [db, currentRev, updateCurrentRev]
  );

  const deleteItem = useCallback(
    (itemId: string) => {
      if (itemId === 'it_appearance_1') {
        showToast('⚠️ 第 1 項「外觀」為固定項次，不可刪除');
        return;
      }
      updateCurrentRev((rev) => ({
        ...rev,
        items: ensureAppearanceFirstItem(
          rev.items.filter((it) => it.id !== itemId && !isAppearanceItem(it))
        ),
      }));
      if (selectedItemId === itemId) setSelectedItemId(null);
      showToast('✓ 已刪除球標並從 2 重新編號');
    },
    [updateCurrentRev, selectedItemId, showToast]
  );

  const deleteItemsBatch = useCallback(
    (itemIds: string[]) => {
      const idSet = new Set(itemIds.filter((id) => id !== 'it_appearance_1'));
      if (idSet.size === 0) return;
      updateCurrentRev((rev) => ({
        ...rev,
        items: ensureAppearanceFirstItem(
          rev.items.filter((it) => !idSet.has(it.id))
        ),
      }));
      if (selectedItemId && idSet.has(selectedItemId)) setSelectedItemId(null);
      showToast(`✓ 已批量刪除 ${idSet.size} 筆球標並從 2 重新編號`);
    },
    [updateCurrentRev, selectedItemId, showToast]
  );

  const replaceRevisionItems = useCallback(
    (items: DimensionItem[]) => {
      updateCurrentRev((rev) => ({ ...rev, items: ensureAppearanceFirstItem(items) }));
      setSelectedItemId(null);
    },
    [updateCurrentRev]
  );

  const rotateCurrentDrawing = useCallback(
    (deltaDeg: 90 | -90) => {
      if (!currentRev) return;
      updateCurrentRev((rev) => {
        const oldRot = (((rev.drawingRotation || 0) % 360) + 360) % 360;
        const newRot = (((oldRot + deltaDeg) % 360) + 360) % 360;
        const rotatedItems = rev.items.map((it) => {
          const ox = Number(it.x);
          const oy = Number(it.y);
          return deltaDeg === 90
            ? { ...it, x: round4(100 - oy), y: round4(ox) }
            : { ...it, x: round4(oy), y: round4(100 - ox) };
        });
        return { ...rev, drawingRotation: newRot, items: rotatedItems };
      });
      showToast(`↻ 圖面已${deltaDeg > 0 ? '順時針' : '逆時針'}旋轉 90°`);
    },
    [currentRev, updateCurrentRev, showToast]
  );

  const isInitialRevision = currentRev ? getRevisionNumber(currentRev.revCode) === 1 : false;
  const ecSymbols = useMemo(
    () => currentRev?.ecSymbols ?? [],
    [currentRev?.ecSymbols]
  );

  return {
    db, currentPart, currentRev, ecSymbols, isInitialRevision,
    selectedItemId, setSelectedItemId, loading, saving, savePending, saveError, saveConflict, error,
    isCurrentDb: (candidate: FaiDatabase) => latest.current === candidate,
    toast, showToast, saveDb, updateCurrentRev, switchPart,
    setSelectedRevId, addBalloonItem, updateItemField, deleteItem,
    deleteItemsBatch, replaceRevisionItems, rotateCurrentDrawing,
    reloadDb: loadInitialDb,
  };
}
