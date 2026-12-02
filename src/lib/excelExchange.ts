import ExcelJS from 'exceljs';
import type { DimensionItem, Part, Revision } from '@/types/fai';

const HEADER_COLUMNS = [
  '流水號 (No)',
  '圖面X(%)',
  '圖面Y(%)',
  '規格公差 (Spec)',
  '量具代號 (Tool)',
  '重點尺寸 (Y/N)',
  '設變符號 (例:1,2)',
  '本次變更 (Y/N)',
  '前次規格 (PrevSpec)',
  '前次量具 (PrevTool)',
  '項目識別碼',
];

function toBoolFlag(value: boolean): string {
  return value ? 'Y' : 'N';
}

function parseBoolCell(raw: ExcelJS.CellValue): boolean {
  const s = String(raw ?? '').trim().toUpperCase();
  return s === 'Y' || s === 'YES' || s === 'TRUE' || s === '1' || s === '是';
}

function cellToString(raw: ExcelJS.CellValue): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'object' && 'text' in raw && typeof raw.text === 'string') {
    return raw.text.trim();
  }
  if (typeof raw === 'object' && 'result' in raw) {
    return String(raw.result ?? '').trim();
  }
  return String(raw).trim();
}

function cellToNumber(raw: ExcelJS.CellValue, fallback: number): number {
  const num = Number(cellToString(raw));
  return Number.isFinite(num) ? num : fallback;
}

/**
 * 匯出球標座標與尺寸規格公差設定（不含實際量測數值，供下次或設變直接匯入使用）
 */
export async function exportRevisionDataToExcel(part: Part, rev: Revision): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('球標與規格資料');

  sheet.addRow(HEADER_COLUMNS);
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };

  for (const item of rev.items) {
    sheet.addRow([
      item.no,
      item.x,
      item.y,
      item.spec,
      item.tool,
      toBoolFlag(item.isKey),
      item.ecNums.join(','),
      toBoolFlag(item.isChanged),
      item.prevData?.spec ?? '',
      item.prevData?.tool ?? '',
      item.id,
    ]);
  }

  sheet.columns.forEach((col, idx) => {
    col.width = idx === 3 ? 22 : 16;
  });
  sheet.getColumn(11).hidden = true;

  const infoSheet = workbook.addWorksheet('版次資訊');
  infoSheet.addRow(['品號', part.partNo]);
  infoSheet.addRow(['品名', part.partName]);
  infoSheet.addRow(['圖號', part.drawingNo]);
  infoSheet.addRow(['版次', rev.revCode]);
  infoSheet.addRow(['設變單號', rev.ecnNo]);
  infoSheet.addRow(['匯出時間', new Date().toLocaleString('zh-TW')]);
  infoSheet.addRow(['品名識別碼', part.id]);
  infoSheet.addRow(['版次識別碼', rev.id]);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeName = `FAI球標與規格_${part.partNo}_${rev.revCode}`.replace(/[\\/:*?"<>|]/g, '_');
  anchor.href = url;
  anchor.download = `${safeName}.xlsx`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * 匯入球標座標與尺寸規格公差（實際量測數值格一律保持空白，方便直接重新 KEY 數據）
 */
export async function importItemsFromExcelFile(file: File, part: Part, revision: Revision): Promise<DimensionItem[]> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);

  const sheet =
    workbook.getWorksheet('球標與規格資料') ??
    workbook.getWorksheet('量測與球標資料') ??
    workbook.worksheets[0];
  if (!sheet) {
    throw new Error('Excel 檔案中找不到工作表');
  }

  const items: DimensionItem[] = [];
  const matched = new Set<string>();
  const stamp = Date.now();
  const existing = new Map(revision.items.map((item) => [item.id, item]));
  const metadata = new Map<string, string>();
  workbook.getWorksheet('版次資訊')?.eachRow((row) => {
    metadata.set(cellToString(row.getCell(1).value), cellToString(row.getCell(2).value));
  });
  const sameRevision = metadata.get('版次識別碼') === revision.id && metadata.get('品名識別碼') === part.id;
  const matchingLegacy = !metadata.get('版次識別碼') && (!metadata.size
    || (metadata.get('圖號') === part.drawingNo && metadata.get('版次') === revision.revCode));

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const spec = cellToString(row.getCell(4).value);
    const xRaw = cellToString(row.getCell(2).value);
    const yRaw = cellToString(row.getCell(3).value);
    if (!spec && !xRaw && !yRaw) return;

    const ecRaw = cellToString(row.getCell(7).value);
    const ecNums = ecRaw
      ? ecRaw.split(/[,，\s]+/).map((s) => s.replace(/^△/, '').trim()).filter(Boolean)
      : [];
    const prevSpec = cellToString(row.getCell(9).value);
    const prevTool = cellToString(row.getCell(10).value);
    const stableId = cellToString(row.getCell(11).value);
    const no = cellToNumber(row.getCell(1).value, 0);
    const x = cellToNumber(row.getCell(2).value, 50);
    const y = cellToNumber(row.getCell(3).value, 50);
    const tool = cellToString(row.getCell(5).value) || 'C';
    const legacyMatches = matchingLegacy ? revision.items.filter((item) =>
      item.no === no && item.x === x && item.y === y && item.spec === spec && item.tool === tool) : [];
    const match = sameRevision && stableId ? existing.get(stableId) : legacyMatches.length === 1 ? legacyMatches[0] : undefined;
    if (match && matched.has(match.id)) throw new Error(`第 ${rowNumber} 列重複對應到同一個尺寸項目。`);
    if (match) matched.add(match.id);

    items.push({
      id: match?.id ?? `it_${stamp}_${items.length + 1}`,
      no: items.length + 1,
      x,
      y,
      spec,
      tool,
      isKey: parseBoolCell(row.getCell(6).value),
      ecNums,
      revSymbol: ecNums.map((n) => `△${n}`).join(' '),
      isChanged: parseBoolCell(row.getCell(8).value),
      samples: Array<string>(20).fill(''),
      prevData: prevSpec ? { spec: prevSpec, tool: prevTool || 'C', samples: [] } : null,
    });
  });

  if (items.length === 0) {
    throw new Error('Excel 檔案中沒有可匯入的球標與規格資料');
  }
  return items;
}
