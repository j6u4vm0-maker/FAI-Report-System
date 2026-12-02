import ExcelJS from 'exceljs';
import { BATCH_COLUMNS, getReportSampleRows, readSample } from '@/lib/batchSamples';
import { loadKstLogoBuffer } from '@/lib/exportDocxXml';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import {
  computeBatchMeasurementStats,
  isEyeInspectionTool,
  reportInspectionTools,
  specificationForBatch,
  usesVisualEntry,
  shouldSlashUnusedToolCell,
  STANDARD_INSPECTION_TOOLS,
} from '@/lib/reportLayout';
import type { FaiHistoryEntry, GeneralTolerancePreset, Part, Revision, ToolDefinition } from '@/types/fai';
import { formatPinGaugeSample } from '@/lib/pinGauge';
import { formatMoldCavities, formatMoldList, moldsForRevision } from '@/lib/reportRecords';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } },
};

const CJK_CHAR_RE = /[\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

function splitMixedScriptRuns(text: string): Array<{ text: string; isCjk: boolean }> {
  const runs: Array<{ text: string; isCjk: boolean }> = [];
  for (const ch of text) {
    const isSpace = ch === ' ' || ch === '\t' || ch === '\n';
    const isCjk = isSpace ? (runs[runs.length - 1]?.isCjk ?? false) : CJK_CHAR_RE.test(ch);
    const last = runs[runs.length - 1];
    if (last && last.isCjk === isCjk) {
      last.text += ch;
    } else {
      runs.push({ text: ch, isCjk });
    }
  }
  return runs;
}

function applyMixedFontToCell(cell: ExcelJS.Cell): void {
  const val = cell.value;
  if (val && typeof val === 'object' && 'richText' in val) return;

  const baseSize = Math.max(8, cell.font?.size ?? 11);
  const baseFont: Partial<ExcelJS.Font> = { ...cell.font, size: baseSize };

  if (typeof val !== 'string' || val === '') {
    cell.font = { ...baseFont, name: 'Arial' };
    return;
  }

  const runs = splitMixedScriptRuns(val);
  if (runs.length <= 1) {
    cell.font = { ...baseFont, name: runs[0]?.isCjk ? '新細明體' : 'Arial' };
    return;
  }

  cell.value = {
    richText: runs.map((run) => ({
      text: run.text,
      font: { ...baseFont, name: run.isCjk ? '新細明體' : 'Arial' },
    })),
  };
}

function applyBorderRange(
  sheet: ExcelJS.Worksheet,
  startRow: number,
  endRow: number,
  startCol = 1,
  endCol = 8
): void {
  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      const cell = sheet.getCell(r, c);
      cell.border = { ...THIN_BORDER, ...(cell.border ?? {}) };
      if (!cell.isMerged || cell.master === cell) {
        applyMixedFontToCell(cell);
      }
      if (!cell.alignment) {
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      }
    }
  }
}

export async function buildReportXlsxBuffer(
  part: Part,
  rev: Revision,
  preset: GeneralTolerancePreset | null | undefined,
  tools?: ToolDefinition[],
  legacyJudgment = false,
  history: FaiHistoryEntry[] = [],
  historyNotes = '',
  moldNo = '',
  moldCave = '',
): Promise<Buffer> {
  const activeTools = reportInspectionTools(rev, tools?.length ? tools : STANDARD_INSPECTION_TOOLS);
  const wb = new ExcelJS.Workbook();
  const coverWs = wb.addWorksheet('FAI履歷');
  const logoBuf = loadKstLogoBuffer();

  coverWs.columns = [
    { width: 14 }, { width: 14 }, { width: 22 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 12 },
  ];
  coverWs.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.3, right: 0.3, top: 0.35, bottom: 0.45, header: 0.15, footer: 0.2 } };
  coverWs.properties.defaultRowHeight = 28;
  const coverTitle = coverWs.addRow(['', '', 'First Article Inspection Report', '', '', '', '']);
  coverWs.mergeCells(1, 1, 1, 2);
  coverWs.mergeCells(1, 3, 1, 7);
  coverTitle.height = 42;
  coverWs.getCell(1, 3).value = { richText: [
    { text: 'First Article Inspection Report\n', font: { name: 'Arial', size: 18, bold: true } },
    { text: '首 件 檢 查 報 告', font: { name: '新細明體', size: 10 } },
  ] };
  if (logoBuf) {
    const logoId = wb.addImage({ base64: logoBuf.toString('base64'), extension: 'jpeg' });
    coverWs.addImage(logoId, { tl: { col: 0.25, row: 0.08 }, ext: { width: 102, height: 39 } });
  }
  const coverPartRow = coverWs.addRow(['Part No. 品名', '', part.partNo || part.partName || '', '', '', '', '']);
  coverWs.mergeCells(coverPartRow.number, 1, coverPartRow.number, 2);
  coverWs.mergeCells(coverPartRow.number, 3, coverPartRow.number, 7);
  coverPartRow.height = 27;
  const molds = moldsForRevision(rev);
  const coverMetaRow = coverWs.addRow(['Drawing No. 圖號', part.drawingNo || '', 'Mold No. 模具編號', formatMoldList(molds) || moldNo, 'Mold Cave 模穴數', formatMoldCavities(molds) || moldCave, '']);
  coverWs.mergeCells(coverMetaRow.number, 6, coverMetaRow.number, 7);
  coverMetaRow.height = 34;
  const coverHistoryTitle = coverWs.addRow(['FAI Curriculum Vitae (FAI 履歷)']);
  coverWs.mergeCells(coverHistoryTitle.number, 1, coverHistoryTitle.number, 7);
  coverHistoryTitle.font = { bold: true, size: 11 };
  coverHistoryTitle.height = 22;
  const coverHeaders = coverWs.addRow([
    'FAI NO.／Date 日期', 'Content 內容', 'File Name 檔名名稱', 'Project No. 專案代號',
    'Inspection 檢驗者', 'Confirm 確認者', 'Sample sign 樣品簽收',
  ]);
  coverHeaders.height = 40;
  coverHeaders.font = { name: 'Arial', size: 9, bold: true };
  const coverHistory = history.slice(0, 10);
  for (let index = 0; index < 10; index++) {
    const item = coverHistory[index];
    const row = coverWs.addRow(item ? [
      `${item.faiNo}${item.date ? `\n${item.date.replace(/-/g, '/')}` : ''}`,
      item.content, item.fileName, item.projectNo, item.inspector, item.confirmer, item.sampleSign,
    ] : ['', '', '', '', '', '', '']);
    row.height = 38;
  }
  const notesRow = coverWs.addRow([`報告履歷與備註(Report history and notes)${historyNotes ? `\n${historyNotes}` : ''}`]);
  coverWs.mergeCells(notesRow.number, 1, notesRow.number, 7);
  notesRow.height = 78;
  notesRow.getCell(1).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
  applyBorderRange(coverWs, 1, coverWs.rowCount, 1, 7);
  for (let row = 1; row <= coverWs.rowCount; row++) {
    for (let col = 1; col <= 7; col++) {
      coverWs.getCell(row, col).alignment = { ...(coverWs.getCell(row, col).alignment ?? {}), vertical: row === 16 ? 'top' : 'middle', horizontal: row === 16 ? 'left' : 'center', wrapText: true };
    }
  }
  coverWs.getCell(1, 3).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  coverWs.getCell(notesRow.number, 1).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };

  for (let start = 10; start < history.length; start += 20) {
    const continuation = wb.addWorksheet(`FAI履歷續${Math.floor(start / 20) + 1}`);
    continuation.columns = coverWs.columns;
    continuation.pageSetup = coverWs.pageSetup;
    continuation.addRow(['FAI Curriculum Vitae (FAI 履歷) - Continued']);
    continuation.mergeCells(1, 1, 1, 7);
    continuation.addRow([
      'FAI NO.／Date 日期', 'Content 內容', 'File Name 檔名名稱', 'Project No. 專案代號',
      'Inspection 檢驗者', 'Confirm 確認者', 'Sample sign 樣品簽收',
    ]);
    const header = continuation.getRow(2);
    header.height = 40;
    header.font = { name: 'Arial', size: 9, bold: true };
    for (const item of history.slice(start, start + 20)) {
      const row = continuation.addRow([
        `${item.faiNo}${item.date ? `\n${item.date.replace(/-/g, '/')}` : ''}`,
        item.content, item.fileName, item.projectNo, item.inspector, item.confirmer, item.sampleSign,
      ]);
      row.height = 38;
    }
    applyBorderRange(continuation, 1, continuation.rowCount, 1, 7);
  }

  const ws = wb.addWorksheet('FAI量測報告');

  ws.columns = [
    { width: 8 },
    { width: 22 },
    { width: 10 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
  ];

  // Row 1: KST Logo + FAI - Dimension Measurements / 首 件 檢 查 - 尺 寸 量 測
  const titleRow = ws.addRow(['']);
  titleRow.height = 46;
  ws.mergeCells(1, 1, 1, 8);
  ws.getCell(1, 1).value = {
    richText: [
      { text: 'FAI - Dimension Measurements\n', font: { name: 'Arial', size: 16, bold: true } },
      { text: '首  件  檢  查  -  尺  寸  量  測', font: { name: '新細明體', size: 11 } },
    ],
  };
  if (logoBuf) {
    const logoId = wb.addImage({ base64: logoBuf.toString('base64'), extension: 'jpeg' });
    ws.addImage(logoId, { tl: { col: 0.9, row: 0.12 }, ext: { width: 92, height: 44 } });
  }

  // Row 2: Part No. 品名
  const partRow = ws.addRow(['Part No. 品名', '', '', part.partNo || part.partName || '']);
  ws.mergeCells(partRow.number, 1, partRow.number, 3);
  ws.mergeCells(partRow.number, 4, partRow.number, 8);

  // Row 3: FAI NO (FAI 案號)
  const batchRow = ws.addRow([
    'FAI NO (FAI 案號)',
    '',
    '',
    ...Array.from({ length: 5 }, (_, i) => rev.batches[i]?.batchNo || ''),
  ]);
  ws.mergeCells(batchRow.number, 1, batchRow.number, 3);

  // Row 4: DATE (量測日期)
  const dateRow = ws.addRow([
    'DATE (量測日期)',
    '',
    '',
    ...Array.from({ length: 5 }, (_, i) => rev.batches[i]?.date || ''),
  ]);
  ws.mergeCells(dateRow.number, 1, dateRow.number, 3);

  // Row 5: Inspection Tool header
  const toolHdr = ws.addRow(['Inspection Tool 檢驗工具：']);
  ws.mergeCells(toolHdr.number, 1, toolHdr.number, 8);
  ws.getCell(toolHdr.number, 1).alignment = { vertical: 'middle', horizontal: 'left' };

  // Rows 4..9: B/C/E/F/M/P
  for (const tool of activeTools) {
    const isEye = isEyeInspectionTool(tool);
    const codes = rev.toolCodesByBatch?.[tool.code] || [];
    const r = ws.addRow([
      tool.code,
      tool.name,
      '',
      ...Array.from({ length: 5 }, (_, c) => (isEye ? '' : (codes[c] || ''))),
    ]);
    ws.mergeCells(r.number, 2, r.number, 3);
    ws.getCell(r.number, 2).alignment = { vertical: 'middle', horizontal: 'left' };

    for (let c = 0; c < 5; c++) {
      if (shouldSlashUnusedToolCell(rev, tool, c, activeTools)) {
        r.getCell(4 + c).border = {
          ...THIN_BORDER,
          diagonal: { up: true, down: false, style: 'thin', color: { argb: 'FF000000' } },
        };
      }
    }
  }

  // Row 10: Measurement results header
  const resHdr = ws.addRow(['Measurement results 測量結果：']);
  ws.mergeCells(resHdr.number, 1, resHdr.number, 8);
  ws.getCell(resHdr.number, 1).alignment = { vertical: 'middle', horizontal: 'left' };

  // Rows 11..13: Q'TY, OK, NG
  const stats = computeBatchMeasurementStats(rev, preset, legacyJudgment);
  const rQty = ws.addRow(["Measurement Q'TY 測量數", '', '', ...stats.map((s) => (s.totalQty > 0 ? s.totalQty : ''))]);
  ws.mergeCells(rQty.number, 1, rQty.number, 3);
  const rOk = ws.addRow(["OK Q'TY 合格數", '', '', ...stats.map((s) => (s.totalQty > 0 ? s.okQty : ''))]);
  ws.mergeCells(rOk.number, 1, rOk.number, 3);
  const rNg = ws.addRow(["NG Q'TY 不合格數", '', '', ...stats.map((s) => (s.totalQty > 0 ? s.ngQty : ''))]);
  ws.mergeCells(rNg.number, 1, rNg.number, 3);

  // Row 14: Detail Header
  const detHdr = ws.addRow(['No.', 'Specification 規格值', 'Tool 工具', 'Dimension Measurement (尺 寸 量 測)']);
  ws.mergeCells(detHdr.number, 4, detHdr.number, 8);
  detHdr.height = 24;

  const sampleRows = getReportSampleRows(rev);
  for (const item of rev.items) {
    const parsed = parseAndComputeSpec(item.spec, preset, legacyJudgment);
    const change = item.importedSpecChange;
    const displaySpec = change ? [parsed.displaySpec, '設變前 ' + change.previousSpec, change.note].filter(Boolean).join('\n') : parsed.displaySpec;
    const batchSpecs = BATCH_COLUMNS.map((column) => {
      const spec = specificationForBatch(item, column);
      return spec === item.spec ? parsed : parseAndComputeSpec(spec, preset, legacyJudgment);
    });
    const startR = ws.rowCount + 1;
    for (let r = 0; r < sampleRows; r++) {
      const vals = BATCH_COLUMNS.map((c) => readSample(item.samples, c, r));
      const noLabel = item.isKey ? `[${item.no}]` : String(item.no);
      const noDisplay = item.revSymbol ? `${noLabel}\n${item.revSymbol}` : noLabel;
      const row = ws.addRow([
        r === 0 ? noDisplay : '',
        r === 0 ? displaySpec : '',
        r === 0 ? item.tool : '',
        ...vals.map((value, column) => formatPinGaugeSample(value, batchSpecs[column])),
      ]);
      row.height = item.tool === 'P' ? 34 : 19;

      for (let c = 0; c < 5; c++) {
        const status = evaluateMeasurement(vals[c], batchSpecs[c], usesVisualEntry(item), legacyJudgment, item.tool);
        if (status === 'NG' || status === 'INVALID') {
          row.getCell(4 + c).font = { name: 'Arial', size: 11, bold: true, color: { argb: status === 'NG' ? 'FFCC0000' : 'FF92400E' } };
        }
      }
    }
    const endR = startR + sampleRows - 1;
    ws.mergeCells(startR, 1, endR, 1);
    ws.mergeCells(startR, 2, endR, 2);
    ws.mergeCells(startR, 3, endR, 3);
    ws.getCell(startR, 2).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
  }

  applyBorderRange(ws, 1, ws.rowCount, 1, 8);

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}
