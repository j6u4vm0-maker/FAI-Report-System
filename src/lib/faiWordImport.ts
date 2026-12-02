import { parseAndComputeSpec } from '@/lib/measurementJudgment';
import type { MoldRecord } from '@/types/fai';

interface WordSpecChange {
  previousSpec: string;
  symbol: string;
  note: string;
  previousTool?: string;
}

interface WordFaiItem {
  label: string;
  originalSpec: string;
  spec: string;
  tool: string;
  isKey?: boolean;
  sourceCount?: number;
  imageOnlySpec?: boolean;
  change?: WordSpecChange;
  marks?: { revSymbol: string; ecNums: string[]; isChanged: boolean };
}

export interface WordFaiPreview {
  partName: string;
  drawingNo: string;
  moldNo?: string;
  moldCave?: string;
  molds?: MoldRecord[];
  currentEcNums?: string[];
  items: WordFaiItem[];
  warnings: string[];
}

export interface WordStandardMetadata {
  schema: 1;
  currentEcNums: string[];
  items: Array<{ no: number; spec: string; tool: string; visibleSpecification: string;
    marks: NonNullable<WordFaiItem['marks']>; change?: WordSpecChange }>;
}

export const WORD_STANDARD_IMPORT = 'standard-only';
export const wordPartIdentity = (value: string) => value.normalize('NFKC').trim().toUpperCase();

type Row = string[];
interface WordTable {
  rows: Row[];
  keyRows?: boolean[];
}

const clean = (value = '') => value.replace(/\[Image\]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
const tag = (value = '') => value.replace(/\s+/g, '');
const partTag = /^(?:PartNo\.?|品名)/i;
const historyHeader = /^FAINO\.?案號.*Date日期/i;
const measurementTitle = /^(?:FAI[-–]?DimensionMeasurements|首件檢查[-–]?尺寸量測)/i;
const drawingTag = /^(?:DrawingNo|圖號)/i;
const itemHeader = (row: Row) => /^No\.?$/i.test(tag(row[0])) && /Specification|規格值/i.test(tag(row[1]))
  && /Tool|工具/i.test(tag(row[2])) && /DimensionMeasurement|尺寸量測/i.test(tag(row[3]));

function valueAfter(rows: Row[], label: RegExp): string {
  return rows.find((row) => label.test(tag(row[0])))?.slice(1).map(clean).find(Boolean) ?? '';
}

function coverValue(rows: Row[], label: RegExp): string {
  for (const row of rows) {
    const index = row.findIndex((cell) => label.test(tag(cell)));
    if (index >= 0) return clean(row[index + 1]);
  }
  return '';
}

// Word 把不對稱公差的下公差放在下一段，補成系統可判讀的分隔形式。
function normalizeStackedTolerance(value: string): string {
  return value.replace(/(\+\s*\d+(?:\.\d+)?)\s*\r?\n\s*(-\s*\d+(?:\.\d+)?)/g, '$1/$2');
}

export function isPpapWordLabel(text: string): boolean {
  return /^[\s\[\]()–—-]*(?:ppap(?=$|[\W_])|生產件批准程序)/i.test(text);
}

function measurementSections(tables: WordTable[]) {
  return tables.flatMap(({ rows, keyRows }, tableIndex) => {
    const sections = [];
    let start = 0;
    for (let index = 1; index <= rows.length; index++) {
      if (index < rows.length && !measurementTitle.test(tag(clean(rows[index][0])))) continue;
      const section = rows.slice(start, index);
      const header = section.findIndex(itemHeader);
      if (header >= 0) sections.push({
        headers: section.slice(0, header), rows: section.slice(header + 1),
        keyRows: keyRows?.slice(start + header + 1, index) ?? [],
        tableNumber: tableIndex + 1,
        headerRowNumber: start + header + 1,
      });
      start = index;
    }
    return sections;
  });
}

function readSpecChange(original: string) {
  const normalized = original.normalize('NFKC');
  const marker = /[△Δ∆▲][^\S\r\n]*([0-9]{1,3})/.exec(normalized);
  if (!/[△Δ∆▲]/.test(normalized) && !original.includes('[Image]')) return;
  const lines = clean(normalized.replace(/[△Δ∆▲][^\S\r\n]*[0-9]{0,3}/g, '')).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const specifications = lines.filter((line) => {
    // 設變註記如 1-0-9 是圖面履歷代碼，不能當作「1 個 0、-9 公差」。
    if (/^\d+(?:-\d+){2,}$/.test(line)) return false;
    const parsed = parseAndComputeSpec(line, null);
    return parsed.nominal !== null && parsed.lsl !== null && parsed.usl !== null;
  });
  if (specifications.length !== 2) return;
  return {
    spec: specifications[1],
    change: {
      previousSpec: specifications[0], symbol: marker?.[1] ?? '',
      note: lines.filter((line) => !specifications.includes(line)).join(' '),
    },
  };
}

export function parseWordFai(tables: WordTable[], paragraphs: string[] = [], metadata?: WordStandardMetadata): WordFaiPreview {
  if (paragraphs.some(isPpapWordLabel) || tables.some((table) => table.rows.slice(0, 3)
    .some((row) => row.some((cell) => isPpapWordLabel(clean(cell)))))) {
    throw new Error('偵測到 PPAP 報告。此入口僅支援 FAI Word。');
  }
  const covers = tables.filter(({ rows }) => rows.some((row) => historyHeader.test(tag(row[0]))));
  const sections = measurementSections(tables);
  if (covers.length !== 1 || !sections.length) throw new Error('找不到 FAI 封面或規格表。此入口僅支援 FAI Word。');
  const partName = valueAfter(covers[0].rows, partTag);
  const drawingNo = valueAfter(covers[0].rows, drawingTag);
  const moldNo = coverValue(covers[0].rows, /^MoldNo\.?/i);
  const moldCave = coverValue(covers[0].rows, /^MoldCave/i);
  const moldNames = moldNo.split(/[；;]/).map((value) => value.trim()).filter(Boolean);
  const cavityParts = moldCave.split(/[；;]/).map((value) => value.trim()).filter(Boolean);
  const molds: MoldRecord[] = moldNames.map((name, index) => {
    const cavity = cavityParts[index] ?? '';
    const match = cavity.match(/^(.*?)：\s*(.*?)穴$/);
    return { id: crypto.randomUUID(), moldNo: name, moldCave: match ? match[2] : cavity };
  });
  if (!molds.length && (moldNo || moldCave)) molds.push({ id: crypto.randomUUID(), moldNo, moldCave });
  const sheetParts = sections.map(({ headers }) => valueAfter(headers, partTag));
  if (!partName || !drawingNo || sheetParts.some((name) => wordPartIdentity(name) !== wordPartIdentity(partName))) {
    throw new Error('封面與規格表的品名不一致，或缺少品名、圖號，請先核對 Word。');
  }
  const warnings: string[] = [];
  const items: WordFaiItem[] = [];
  let metadataMatched = false;
  const seen = new Map<string, WordFaiItem>();
  let sourceRows = 0;
  const importIssues: string[] = [];
  for (const { rows, keyRows, tableNumber, headerRowNumber } of sections) {
    for (const [rowIndex, row] of rows.entries()) {
      const [rawLabel = '', originalSpec = '', rawTool = ''] = row;
      if (!rawLabel && !originalSpec && !rawTool) continue;
      const label = clean(rawLabel).replace(/^(\d+)\s*\n樣品\s*\n\d+(?:[–-]\d+)?$/, '$1');
      const tool = clean(rawTool).toUpperCase();
      if (label && !originalSpec && !tool) {
        warnings.push(`原項次 ${label} 只有編號，請依 Word 確認是否須補資料。`);
        continue;
      }
      if (!label) {
        const specLabel = clean(originalSpec).replace(/\s+/g, ' ').slice(0, 80) || '（空白）';
        const toolLabel = tool || '（空白）';
        importIssues.push(`Word 第 ${tableNumber} 個表格、第 ${headerRowNumber + rowIndex + 1} 列：項次空白；規格「${specLabel}」；量具「${toolLabel}」。`);
        continue;
      }
      const normalizedSpec = normalizeStackedTolerance(originalSpec);
      let changed = readSpecChange(normalizedSpec);
      // Auxiliary data never overrides an edited Word specification or tool cell.
      const saved = metadata?.schema === 1 && Array.isArray(metadata.items) && metadata.items.length <= 300
        ? metadata.items.find((item) => item && String(item.no) === label && item.tool === tool
          && typeof item.visibleSpecification === 'string' && tag(item.visibleSpecification.normalize('NFKC')) === tag(originalSpec.normalize('NFKC'))
          && typeof item.spec === 'string' && item.marks && typeof item.marks.revSymbol === 'string'
          && item.spec.length <= 500 && item.marks.revSymbol.length <= 500
          && typeof item.marks.isChanged === 'boolean' && Array.isArray(item.marks.ecNums)
          && item.marks.ecNums.length <= 100 && item.marks.ecNums.every((num) => typeof num === 'string' && /^\d{1,3}$/.test(num))
          && (!item.change || typeof item.change.previousSpec === 'string' && item.change.previousSpec.length <= 500
            && typeof item.change.symbol === 'string' && /^\d{0,3}$/.test(item.change.symbol)
            && typeof item.change.note === 'string' && item.change.note.length <= 500
            && (item.change.previousTool === undefined || typeof item.change.previousTool === 'string' && item.change.previousTool.length <= 500))) : undefined;
      if (saved) {
        metadataMatched = true;
        changed = saved.change ? { spec: saved.spec, change: saved.change } : undefined;
      }
      const spec = saved?.spec ?? changed?.spec ?? clean(normalizedSpec);
      const imageOnlySpec = !spec && originalSpec.includes('[Image]');
      if (!spec && !imageOnlySpec) throw new Error(`原項次 ${label} 缺少規格，請先核對 Word。`);
      sourceRows++;
      const previous = seen.get(label);
      if (previous) {
        // 同項次只有規格、量具與設變資訊一致才是續列，衝突必須由使用者核對。
        if (tag(previous.spec) !== tag(spec) || previous.tool !== tool
            || tag(previous.originalSpec) !== tag(originalSpec)
            || JSON.stringify(previous.change) !== JSON.stringify(changed?.change)) {
          throw new Error(`原項次 ${label} 的重複列規格、量具或設變資料不同，無法合併，請先核對 Word。`);
        }
        previous.sourceCount = (previous.sourceCount ?? 1) + 1;
        previous.isKey ||= keyRows[rowIndex] === true;
        continue;
      }
      if (changed && !changed.change.symbol && (!saved || saved.marks.isChanged || changed.change.previousSpec !== spec)) warnings.push(`原項次 ${label} 未能辨識設變編號，請對照 Word 填寫 △ 編號。`);
      else if (!changed && originalSpec.includes('[Image]')) warnings.push(`原項次 ${label} 的規格含圖片，請對照 Word 補填。`);
      const item = { label, originalSpec, spec, tool, sourceCount: 1, isKey: keyRows[rowIndex] === true, imageOnlySpec,
        change: changed?.change, ...(saved && { marks: saved.marks }) };
      items.push(item);
      seen.set(label, item);
    }
  }
  if (importIssues.length) {
    throw new Error(`無法匯入：發現 ${importIssues.length} 列有資料但缺少原項次，請回 Word 檢查：\n${importIssues.map((issue, index) => `${index + 1}. ${issue}`).join('\n')}`);
  }
  if (!items.length || items.length > 300) throw new Error('規格表的有效項目必須介於 1 至 300 項。');
  const appearance = items.filter((item) => item.spec === '外觀');
  if (appearance.length > 1) throw new Error('Word 有多列外觀項目，請先確認要使用哪一列。');
  if (!appearance.length) warnings.push('Word 未提供外觀項目，系統會加入第 1 項外觀。');
  else if (items[0] !== appearance[0]) {
    items.splice(items.indexOf(appearance[0]), 1);
    items.unshift(appearance[0]);
  }
  if (sourceRows > items.length) warnings.push(`已將 ${sourceRows} 列合併為 ${items.length} 個標準項目；相同項次的模穴量測續列不另建項目。`);
  const currentEcNums = metadataMatched && Array.isArray(metadata?.currentEcNums)
    && metadata.currentEcNums.length <= 100 && metadata.currentEcNums.every((num) => typeof num === 'string' && /^\d{1,3}$/.test(num))
    ? metadata.currentEcNums : undefined;
  return { partName, drawingNo, moldNo, moldCave, molds, items, warnings, ...(currentEcNums && { currentEcNums }) };
}
