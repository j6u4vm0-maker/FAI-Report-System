import { evaluateMeasurement, parseAndComputeSpec, type MeasurementJudgment } from '@/lib/measurementJudgment';
import { BATCH_COLUMNS, hasSampleValue, maxSampleRowsForLength, readSample } from '@/lib/batchSamples';
import { filledGridSamples } from '@/lib/sampleGrid';
import type {
  DimensionItem,
  GeneralTolerancePreset,
  ParsedTolerance,
  Revision,
  ToolDefinition,
} from '@/types/fai';

export const STANDARD_INSPECTION_TOOLS: ToolDefinition[] = [
  { code: 'B', name: 'Else 其他', decimals: 2 },
  { code: 'C', name: 'Caliper 游標卡尺', decimals: 2 },
  { code: 'E', name: 'Eye examination 目視', decimals: 2 },
  { code: 'F', name: 'Projection 投影機', decimals: 3 },
  { code: 'M', name: 'Micrometers 分厘卡', decimals: 2 },
  { code: 'P', name: 'Pin Gauge 圓棒', decimals: 2 },
];

export function isAppearanceItem(item: DimensionItem): boolean {
  return item.no === 1 && item.spec.trim() === '外觀';
}

/**
 * 將舊有中文日期 (如 "11月18日")、民國年 (如 "113/06/17") 或 "YYYY-MM-DD" 統一轉為西元 "YYYY/MM/DD"
 */
export function normalizeToWesternDate(
  rawDate: string | undefined,
  batchNo?: string,
  revDate?: string
): string {
  const s = String(rawDate ?? '').trim();
  if (!s) return '';

  // 1. 已是 YYYY/MM/DD 或 YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}/${isoMatch[2].padStart(2, '0')}/${isoMatch[3].padStart(2, '0')}`;
  }

  // 2. 民國年 YYY/MM/DD (如 113/06/17)
  const rocMatch = s.match(/^(\d{2,3})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (rocMatch) {
    const year = Number(rocMatch[1]) + 1911;
    return `${year}/${rocMatch[2].padStart(2, '0')}/${rocMatch[3].padStart(2, '0')}`;
  }

  // 3. 中文 "M月D日" (如 "11月18日") -> 由案號 (如 C112...) 或版次日期推算西元年
  const cnMatch = s.match(/^(\d{1,2})月(\d{1,2})日?$/);
  if (cnMatch) {
    let year = new Date().getFullYear();
    const bMatch = String(batchNo ?? '').match(/^[A-Za-z](\d{3})\d+/);
    const rMatch = String(revDate ?? '').match(/^(\d{4})/);
    if (bMatch) {
      year = Number(bMatch[1]) + 1911;
    } else if (rMatch) {
      year = Number(rMatch[1]);
    }
    return `${year}/${cnMatch[1].padStart(2, '0')}/${cnMatch[2].padStart(2, '0')}`;
  }

  return s;
}

export function createDefaultAppearanceItem(): DimensionItem {
  return {
    id: 'it_appearance_1',
    no: 1,
    x: -10,
    y: -10,
    spec: '外觀',
    tool: 'E',
    isKey: false,
    revSymbol: '',
    isChanged: false,
    samples: ['OK', ...Array<string>(19).fill('')],
    ecNums: [],
  };
}

/**
 * 確保第 1 項永遠是「外觀 (Tool: E)」，且其餘圖面球標從 2 開始依序編號
 */
export function ensureAppearanceFirstItem(items: DimensionItem[]): DimensionItem[] {
  const existingApp = items.find((it) => it.spec.trim() === '外觀' || it.id === 'it_appearance_1');
  const appItem: DimensionItem = existingApp
    ? { ...existingApp, id: 'it_appearance_1', no: 1, x: -10, y: -10, spec: '外觀', tool: 'E' }
    : createDefaultAppearanceItem();

  const others = items
    .filter((it) => it !== existingApp && it.id !== 'it_appearance_1')
    .map((it, idx) => ({ ...it, no: idx + 2 }));

  return [appItem, ...others];
}

export interface BatchStats {
  totalQty: number;
  okQty: number;
  ngQty: number;
}

export function specificationForBatch(item: DimensionItem, column: number): string {
  return item.importedSpecChange?.batchVersions[column] === 'previous'
    ? item.importedSpecChange.previousSpec : item.spec;
}

/**
 * 計算 5 個批號欄各自對應的：
 * - totalQty (測量數)：該欄有填入量測值的總項次數
 * - okQty (合格數)：該欄合格的項次數
 * - ngQty (不合格數)：該欄不合格的項次數
 */
export function computeBatchMeasurementStats(
  rev: Revision,
  preset: GeneralTolerancePreset | null | undefined,
  legacy = false,
  sampleGrid = false,
): BatchStats[] {
  const stats: BatchStats[] = [];
  const parsedCache = new Map<string, ParsedTolerance>();
  const getParsed = (rawSpec: string): ParsedTolerance => {
    const cached = parsedCache.get(rawSpec);
    if (cached) return cached;
    const next = parseAndComputeSpec(rawSpec, preset, legacy);
    parsedCache.set(rawSpec, next);
    return next;
  };
  for (const col of BATCH_COLUMNS) {
    let totalQty = 0;
    let okQty = 0;
    let ngQty = 0;

    for (const item of rev.items) {
      const parsed = getParsed(specificationForBatch(item, col));
      const visual = usesVisualEntry(item);
      let itemMeasuredInCol = false;
      let itemNgInCol = false;
      let itemInvalidInCol = false;

      if (sampleGrid && col === 0) {
        for (const { value: val } of filledGridSamples(item.samples)) {
          if (!hasSampleValue(val)) continue;
          const result = evaluateMeasurement(val, parsed, visual, legacy, item.tool);
          if (result === 'REFERENCE') continue;
          itemMeasuredInCol = true;
          if (result === 'NG') itemNgInCol = true;
          if (result === 'INVALID') itemInvalidInCol = true;
        }
      } else {
        const rows = maxSampleRowsForLength(item.samples.length);
        for (let row = 0; row < rows; row++) {
          const val = readSample(item.samples, col, row);
          if (!hasSampleValue(val)) continue;
          const result = evaluateMeasurement(val, parsed, visual, legacy, item.tool);
          if (result === 'REFERENCE') continue;
          itemMeasuredInCol = true;
          if (result === 'NG') itemNgInCol = true;
          if (result === 'INVALID') itemInvalidInCol = true;
        }
      }

      if (itemMeasuredInCol) {
        totalQty++;
        if (itemNgInCol) ngQty++;
        else if (!itemInvalidInCol) okQty++;
      }
    }

    stats.push({ totalQty, okQty, ngQty });
  }
  return stats;
}

export function getItemJudgment(
  item: DimensionItem,
  valStr: string,
  preset: GeneralTolerancePreset | null | undefined,
  legacy = false,
): MeasurementJudgment {
  return evaluateMeasurement(valStr, parseAndComputeSpec(item.spec, preset, legacy), usesVisualEntry(item), legacy, item.tool);
}

export function usesVisualEntry(item: DimensionItem): boolean {
  return item.tool === 'E' || isAppearanceItem(item);
}

export function standardItemIssues(revision: Revision, preset: GeneralTolerancePreset | null, tools: ToolDefinition[]): string[] {
  const codes = new Set(tools.map((tool) => tool.code));
  return revision.items.flatMap((item) => {
    if (!item.tool.trim() || !codes.has(item.tool)) return [`第 ${item.no} 項請選擇有效的量具。`];
    if (!item.spec.trim()) return [`第 ${item.no} 項缺少規格。`];
    if (!usesVisualEntry(item) && parseAndComputeSpec(item.spec, preset).tolType === 'custom') {
      return [`第 ${item.no} 項無法判讀規格「${item.spec}」，請確認公差格式與一般公差設定。`];
    }
    return [];
  });
}

type ToolUsage = Pick<Revision, 'enabledToolCodes' | 'toolCodesByBatch'> & { items: readonly { tool: string }[] };

export function inspectionToolCodes(rev: ToolUsage): Set<string> {
  const codes = new Set(['E', ...rev.items.map((item) => item.tool), ...(rev.enabledToolCodes ?? [])]);
  for (const [code, entries] of Object.entries(rev.toolCodesByBatch ?? {})) {
    if (!rev.enabledToolCodes && entries.some((entry) => entry.trim())) codes.add(code);
  }
  return codes;
}

export function reportInspectionTools(rev: ToolUsage, tools: ToolDefinition[]): ToolDefinition[] {
  const codes = inspectionToolCodes(rev);
  return tools.filter((tool) => codes.has(tool.code));
}

/**
 * 判斷檢驗工具是否為「目視 (Eye examination)」
 */
export function isEyeInspectionTool(tool: ToolDefinition): boolean {
  const code = tool.code.trim().toUpperCase();
  const nameLower = tool.name.toLowerCase();
  return code === 'E' || tool.name.includes('目視') || nameLower.includes('eye');
}

/**
 * 判斷檢驗工具在指定批號欄 (colIdx: 0~4) 是否應畫上「由右至左斜線 (╱)」：
 * - 目視工具：永遠維持空白，不畫斜線
 * - 尚未啟用的空白批號欄：維持全空白，不畫斜線
 * - 已啟用的批號欄（有填案號、日期、量測數值或任一儀器編號）：
 *   若該工具未填儀器編號且未被使用，回傳 true
 */
export function shouldSlashUnusedToolCell(
  rev: Revision,
  tool: ToolDefinition,
  colIdx: number,
  allTools: ToolDefinition[],
  sampleGrid = false,
): boolean {
  if (isEyeInspectionTool(tool)) return false;

  const toolCodeVal = String(rev.toolCodesByBatch?.[tool.code]?.[colIdx] ?? '').trim();
  if (toolCodeVal !== '') return false;

  const batch = rev.batches[colIdx];
  const hasBatchHeader = Boolean(batch?.batchNo?.trim() || batch?.date?.trim());
  const hasAnyToolCodeInCol = allTools.some(
    (t) =>
      !isEyeInspectionTool(t) &&
      String(rev.toolCodesByBatch?.[t.code]?.[colIdx] ?? '').trim() !== ''
  );
  const hasSampleInCol = (item: DimensionItem): boolean => {
    if (sampleGrid && colIdx === 0) return !filledGridSamples(item.samples).next().done;
    const rows = maxSampleRowsForLength(item.samples.length);
    for (let r = 0; r < rows; r++) {
      if (hasSampleValue(readSample(item.samples, colIdx, r))) return true;
    }
    return false;
  };
  const hasAnySampleInCol = rev.items.some(hasSampleInCol);

  if (!hasBatchHeader && !hasAnyToolCodeInCol && !hasAnySampleInCol) {
    return false;
  }

  if (hasAnySampleInCol) {
    const usedWithSamples = rev.items.some((it) => it.tool === tool.code && hasSampleInCol(it));
    return !usedWithSamples;
  }

  return !rev.items.some((it) => it.tool === tool.code);
}
