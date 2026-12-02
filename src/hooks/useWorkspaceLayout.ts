'use client';

import { useCallback, useEffect, useState } from 'react';

export interface WorkspaceLayoutPrefs {
  leftRatio: number;
  compactReportTop: boolean;
  compactStandardTop: boolean;
  largeTable: boolean;
}

export const WORKSPACE_LAYOUT_STORAGE_KEY = 'kst_fai_workspace_layout_v1';

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayoutPrefs = {
  leftRatio: 0.4,
  compactReportTop: true,
  compactStandardTop: false,
  largeTable: true,
};

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_WORKSPACE_LAYOUT.leftRatio;
  return Math.min(0.78, Math.max(0.22, Math.round(ratio * 1000) / 1000));
}

export function normalizeWorkspaceLayout(raw: unknown): WorkspaceLayoutPrefs {
  if (!raw || typeof raw !== 'object') return DEFAULT_WORKSPACE_LAYOUT;
  const candidate = raw as Partial<WorkspaceLayoutPrefs>;
  return {
    leftRatio: clampSplitRatio(typeof candidate.leftRatio === 'number' ? candidate.leftRatio : DEFAULT_WORKSPACE_LAYOUT.leftRatio),
    compactReportTop: typeof candidate.compactReportTop === 'boolean' ? candidate.compactReportTop : DEFAULT_WORKSPACE_LAYOUT.compactReportTop,
    compactStandardTop: typeof candidate.compactStandardTop === 'boolean' ? candidate.compactStandardTop : DEFAULT_WORKSPACE_LAYOUT.compactStandardTop,
    largeTable: typeof candidate.largeTable === 'boolean' ? candidate.largeTable : DEFAULT_WORKSPACE_LAYOUT.largeTable,
  };
}

export function useWorkspaceLayout() {
  const [prefs, setPrefs] = useState<WorkspaceLayoutPrefs>(DEFAULT_WORKSPACE_LAYOUT);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(WORKSPACE_LAYOUT_STORAGE_KEY);
      if (saved) setPrefs(normalizeWorkspaceLayout(JSON.parse(saved)));
    } catch {
      // 忽略本機偏好讀取失敗
    }
    setHydrated(true);
  }, []);

  const persist = useCallback((updater: (prev: WorkspaceLayoutPrefs) => WorkspaceLayoutPrefs) => {
    setPrefs((prev) => {
      const next = normalizeWorkspaceLayout(updater(prev));
      try {
        window.localStorage.setItem(WORKSPACE_LAYOUT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // 忽略無痕/滿額儲存錯誤
      }
      return next;
    });
  }, []);

  const setLeftRatio = useCallback((leftRatio: number) => {
    persist((prev) => ({ ...prev, leftRatio }));
  }, [persist]);

  const toggleCompactTop = useCallback((editingStandard: boolean, force?: boolean) => {
    persist((prev) =>
      editingStandard
        ? { ...prev, compactStandardTop: force ?? !prev.compactStandardTop }
        : { ...prev, compactReportTop: force ?? !prev.compactReportTop }
    );
  }, [persist]);

  const toggleLargeTable = useCallback(() => {
    persist((prev) => ({ ...prev, largeTable: !prev.largeTable }));
  }, [persist]);

  return {
    prefs,
    hydrated,
    setLeftRatio,
    toggleCompactTop,
    toggleLargeTable,
  };
}
