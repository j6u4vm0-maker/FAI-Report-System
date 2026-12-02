import type { DimensionItem, EcSymbolConfig, Revision } from '@/types/fai';

export function getCurrentEcSymbolLabel(symbols: EcSymbolConfig[]): string {
  return symbols.filter((symbol) => symbol.isCurrentChange).map((symbol) => `△${symbol.num}`).join(' ');
}

/**
 * 取得預設的快速設變符號編號（優先取標記為「本次變更」的第一個符號）
 */
export function getDefaultQuickEcNum(ecSymbols: EcSymbolConfig[]): string {
  const current = ecSymbols.find((s) => s.isCurrentChange);
  return current?.num ?? ecSymbols[0]?.num ?? '';
}

/**
 * 依設定列表順序整理設變符號編號，並計算顯示文字與 isChanged 狀態
 */
export function computeEcPatchForItem(
  rawNums: string[],
  ecSymbols: EcSymbolConfig[]
): Pick<DimensionItem, 'ecNums' | 'revSymbol' | 'isChanged'> {
  const unique = Array.from(new Set(rawNums));
  const orderMap = new Map(ecSymbols.map((s, idx) => [s.num, idx]));
  const sorted = [...unique].sort((a, b) => {
    const ia = orderMap.get(a);
    const ib = orderMap.get(b);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return a.localeCompare(b);
  });

  const hasCurrentChange = sorted.some((n) =>
    ecSymbols.some((s) => s.num === n && s.isCurrentChange)
  );

  return {
    ecNums: sorted,
    revSymbol: sorted.map((n) => `△${n}`).join(' '),
    isChanged: hasCurrentChange,
  };
}

/**
 * 切換單一項次的指定設變符號
 */
export function toggleEcNumberInItem(
  currentNums: string[],
  targetNum: string,
  ecSymbols: EcSymbolConfig[]
): Pick<DimensionItem, 'ecNums' | 'revSymbol' | 'isChanged'> {
  const exists = currentNums.includes(targetNum);
  const nextNums = exists
    ? currentNums.filter((n) => n !== targetNum)
    : [...currentNums, targetNum];
  return computeEcPatchForItem(nextNums, ecSymbols);
}

/**
 * 對勾選的多筆項次批次新增或移除指定設變符號
 */
export function applyEcBatchToItems(
  items: DimensionItem[],
  targetIds: Set<string>,
  ecNum: string,
  mode: 'add' | 'remove',
  ecSymbols: EcSymbolConfig[]
): DimensionItem[] {
  return items.map((it) => {
    if (!targetIds.has(it.id)) return it;
    const nextNums =
      mode === 'add'
        ? [...it.ecNums, ecNum]
        : it.ecNums.filter((n) => n !== ecNum);
    return {
      ...it,
      ...computeEcPatchForItem(nextNums, ecSymbols),
    };
  });
}

/**
 * 更新設變符號設定並重新同步所有尺寸項次的 isChanged 狀態
 */
export function applyEcSymbolsConfigToRevision(
  rev: Revision,
  symbols: EcSymbolConfig[]
): Revision {
  return {
    ...rev,
    activeRevSymbol: getCurrentEcSymbolLabel(symbols),
    ecSymbols: symbols,
    items: rev.items.map((it) => ({
      ...it,
      ...computeEcPatchForItem(it.ecNums, symbols),
    })),
  };
}
