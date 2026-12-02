import template from '@/lib/templates/fai007c.json';
import { escXml } from '@/lib/exportDocxXml';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import { BATCH_COLUMNS, DEFAULT_SAMPLE_COUNT, findLastFilledSample, getReportSampleRows, readSample } from '@/lib/batchSamples';
import { gridSampleRow, lastFilledGridSample, readGridSample, sampleGridBlocks, SAMPLE_GRID_CAPACITY, SAMPLE_GRID_COLUMNS, SAMPLE_GRID_ROWS } from '@/lib/sampleGrid';
import { computeBatchMeasurementStats, shouldSlashUnusedToolCell, specificationForBatch, STANDARD_INSPECTION_TOOLS, usesVisualEntry } from '@/lib/reportLayout';
import { formatPinGaugeSample, isPinGauge } from '@/lib/pinGauge';
import { buildZipBuffer } from '@/lib/zipBuilder';
import { formatMoldCavities, formatMoldList, moldsForRevision } from '@/lib/reportRecords';
import type { WordStandardMetadata } from '@/lib/faiWordImport';
import type { DimensionItem, FaiHistoryEntry, GeneralTolerancePreset, Part, Revision, ToolDefinition } from '@/types/fai';

type CellTemplate = { cell: string; pPr: string; rPr: string };
type RowTemplate = { row: string; cells: CellTemplate[] };
type Block = { item: DimensionItem; start: number; end: number };
interface CellOptions { color?: string; bold?: boolean; small?: boolean; tail?: string[]; slash?: boolean }
export interface Fai007cOptions {
  measurementReport?: boolean;
  sampleGrid?: boolean;
  legacyJudgment?: boolean;
  history?: FaiHistoryEntry[];
  historyNotes?: string;
  moldNo?: string;
  moldCave?: string;
}

export class GridWordSizeError extends Error {}

function renderCell(cell: CellTemplate, text: string, boxed = false, options: CellOptions = {}): string {
  let properties = boxed ? template.boxedNumberRPr : cell.rPr;
  let paragraphProperties = cell.pPr;
  if (options.color || options.bold || options.small) {
    if (!properties) properties = '<w:rPr></w:rPr>';
    properties = properties.replace(/<w:rPr\s*\/>/, '<w:rPr></w:rPr>');
    if (options.color) properties = properties.replace(/<w:color\b[^>]*\/>/g, '')
      .replace('</w:rPr>', `<w:color w:val="${options.color}"/></w:rPr>`);
    if (options.bold) properties = properties.replace('</w:rPr>', '<w:b/></w:rPr>');
    if (options.small) {
      properties = properties.replace(/<w:sz(?:Cs)?\b[^>]*\/>/g, '')
        .replace('</w:rPr>', '<w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>');
      paragraphProperties = paragraphProperties.replace(/<w:spacing\b[^>]*\/>/g, '');
      if (!paragraphProperties) paragraphProperties = '<w:pPr></w:pPr>';
      paragraphProperties = paragraphProperties.replace(/<w:pPr\s*\/>/, '<w:pPr></w:pPr>')
        .replace('</w:pPr>', '<w:spacing w:before="0" w:after="0" w:line="180" w:lineRule="exact"/></w:pPr>');
    }
  }
  const paragraphs = text.split(/\r?\n/).map((line) =>
    `<w:p>${paragraphProperties}<w:r>${properties}<w:t xml:space="preserve">${escXml(line)}</w:t></w:r></w:p>`).join('');
  const tail = (options.tail ?? []).map((line) => `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="新細明體"/><w:sz w:val="16"/></w:rPr><w:t>${escXml(line)}</w:t></w:r></w:p>`).join('');
  let output = cell.cell.replace('{{CONTENT}}', paragraphs + tail);
  if (options.slash) {
    const slash = '<w:tr2bl w:val="single" w:sz="6" w:color="000000"/>';
    output = output.includes('</w:tcBorders>') ? output.replace('</w:tcBorders>', slash + '</w:tcBorders>')
      : output.replace('</w:tcPr>', `<w:tcBorders>${slash}</w:tcBorders></w:tcPr>`);
  }
  return output;
}

function previousData(item: DimensionItem | undefined) {
  return item?.importedSpecChange ? { spec: item.importedSpecChange.previousSpec, tool: item.prevData?.tool ?? item.tool, note: item.importedSpecChange.note }
    : item?.prevData;
}

function specificationText(item: DimensionItem | undefined, preset: GeneralTolerancePreset | null, legacy = false): string {
  const old = previousData(item);
  const current = item ? parseAndComputeSpec(item.spec, preset, legacy).displaySpec : '';
  const showPrevious = !!old?.spec && !!item && (item.isChanged || old.spec.trim() !== item.spec.trim() || old.tool !== item.tool);
  return item ? [
    ...(showPrevious ? [parseAndComputeSpec(old!.spec, preset, legacy).displaySpec] : []), current,
    item.revSymbol || (showPrevious ? '△' : ''), old?.note,
  ].filter(Boolean).join('\n') : '';
}

function sampleText(item: DimensionItem, column: number, row: number, preset: GeneralTolerancePreset | null, legacy: boolean, sampleGrid = false) {
  const parsed = parseAndComputeSpec(specificationForBatch(item, column), preset, legacy);
  const value = (sampleGrid ? readGridSample : readSample)(item.samples, column, row);
  const result = evaluateMeasurement(value, parsed, usesVisualEntry(item), legacy, item.tool);
  return { text: formatPinGaugeSample(value, parsed), color: result === 'NG' ? 'CC0000' : result === 'INVALID' ? '92400E' : '000000', bold: result === 'NG' || result === 'INVALID' };
}

function renderBlock(rows: RowTemplate[], item: DimensionItem | undefined, preset: GeneralTolerancePreset | null,
  block?: Block, options: Fai007cOptions = {}, showRange = false): string {
  const specification = specificationText(item, preset, options.legacyJudgment);
  return rows.map((row, rowIndex) => row.row.replace('{{CELLS}}', row.cells.map((cell, column) => {
    if (column >= 3 && options.measurementReport && item && block) {
      const value = rowIndex + block.start < block.end ? sampleText(item, column - 3, rowIndex + block.start, preset, !!options.legacyJudgment)
        : { text: '', color: '000000', bold: false };
      return renderCell(cell, value.text, false, { ...value, small: isPinGauge(item.tool) });
    }
    if (rowIndex > 0) return renderCell(cell, '');
    if (column === 0) return renderCell(cell, item ? String(item.no) : '', item?.isKey,
      showRange && block ? { tail: ['樣品', block.end - block.start === 1 ? String(block.start + 1) : `${block.start + 1}–${block.end}`] } : {});
    if (column === 1) return renderCell(cell, specification);
    if (column === 2) return renderCell(cell, item?.tool ?? '');
    return renderCell(cell, '');
  }).join(''))).join('');
}

function textWidth(text: string, size: number): number {
  return [...text].reduce((width, character) => width + (/[\u2e80-\uffff]/.test(character) ? size : size * 0.55), 0);
}

// Keep four sample rows together. Multiline gauges and long specifications need fewer blocks per page.
function blockHeight(block: Block, preset: GeneralTolerancePreset | null, legacy: boolean, first: boolean, sampleGrid = false): number {
  const pin = isPinGauge(block.item.tool);
  let height = 0;
  for (let row = 0; row < 4; row++) {
    let required = first ? 16.8 : 15.8;
    if (block.start + row < block.end) for (const column of sampleGrid ? [0] : BATCH_COLUMNS) {
      const value = sampleText(block.item, column, block.start + row, preset, legacy, sampleGrid).text;
      const lines = value.split(/\r?\n/).reduce((total, line) => total + Math.max(1, Math.ceil(textWidth(line, pin ? 8 : 12) / 60)), 0);
      required = Math.max(required, value ? lines * (pin ? 9 : 14) + 2 : 0);
    }
    height += required;
  }
  const specificationLines = specificationText(block.item, preset, legacy).split(/\r?\n/)
    .reduce((total, line) => total + Math.max(1, Math.ceil(textWidth(line, 12) / 100)), 0);
  return Math.max(height, specificationLines * 14 + 4);
}

function reportHeaders(revision: Revision, preset: GeneralTolerancePreset | null, tools: ToolDefinition[], legacy: boolean, sampleGrid = false) {
  const known = ['B', 'C', 'E', 'F', 'M', 'P'];
  const extraCodes = [...new Set([...revision.items.map((item) => item.tool), ...(revision.enabledToolCodes ?? []),
    ...Object.keys(revision.toolCodesByBatch ?? {}).filter((code) => revision.toolCodesByBatch?.[code]?.some((value) => value.trim()))])]
    .filter((code) => code && !known.includes(code));
  const catalog = [...tools, ...[...known, ...extraCodes].filter((code) => !tools.some((tool) => tool.code === code)).map((code) => ({ code, name: code, decimals: 2 }))];
  const stats = computeBatchMeasurementStats(revision, preset, legacy, sampleGrid);
  const tokens: Record<string, string> = {};
  for (const column of BATCH_COLUMNS) {
    tokens[`BATCH_${column}`] = escXml(revision.batches[column]?.batchNo ?? '');
    tokens[`DATE_${column}`] = escXml(revision.batches[column]?.date ?? '');
    tokens[`TOTAL_${column}`] = stats[column].totalQty ? String(stats[column].totalQty) : '';
    tokens[`OK_${column}`] = stats[column].totalQty ? String(stats[column].okQty) : '';
    tokens[`NG_${column}`] = stats[column].totalQty ? String(stats[column].ngQty) : '';
    tokens[`NGCOLOR_${column}`] = stats[column].ngQty ? 'CC0000' : '000000';
    for (const code of known) {
      tokens[`TOOL_${code}_${column}`] = escXml(revision.toolCodesByBatch?.[code]?.[column] ?? '');
      tokens[`SLASH_${code}_${column}`] = shouldSlashUnusedToolCell(revision, catalog.find((tool) => tool.code === code)!, column, catalog, sampleGrid)
        ? '<w:tr2bl w:val="single" w:sz="6" w:color="000000"/>' : '';
    }
  }
  const expand = (text: string) => text.replace(/\{\{([^}]+)\}\}/g, (match, key: string) => tokens[key] ?? match);
  const extraRows = extraCodes.map((code) => template.extraToolRow.row.replace('{{CELLS}}', template.extraToolRow.cells.map((cell, index) =>
    renderCell(cell, index === 0 ? code : index === 1 ? catalog.find((tool) => tool.code === code)!.name
      : revision.toolCodesByBatch?.[code]?.[index - 2] ?? '', false,
    { slash: index >= 2 && shouldSlashUnusedToolCell(revision, catalog.find((tool) => tool.code === code)!, index - 2, catalog, sampleGrid) })).join('')));
  const first = template.reportFirstHeaders.map(expand);
  first.splice(11, 0, ...extraRows);
  return { first: first.join(''), continuation: template.reportContinuationHeaders.map(expand).join(''), extraRows: extraRows.length };
}

function reportCover(options: Fai007cOptions): string {
  const history = options.history ?? [];
  const count = template.historyRows.length;
  const covers: string[] = [];
  for (let start = 0; start < Math.max(1, history.length); start += count) {
    const rows = template.historyRows.map((row, index) => {
      const entry = history[start + index];
      const values = entry ? [[entry.faiNo, entry.date].filter(Boolean).join('\n'), entry.content, entry.fileName, entry.projectNo, entry.inspector, entry.confirmer, entry.sampleSign] : [];
      return row.row.replace('{{CELLS}}', row.cells.map((cell, column) => renderCell(cell, values[column] ?? '')).join(''));
    }).join('');
    const note = template.notesRow.row.replace('{{CELLS}}', template.notesRow.cells.map((cell) => renderCell(cell,
      `報告履歷與備註(Report history and notes)${start === 0 && options.historyNotes ? '\n' + options.historyNotes : ''}`)).join(''));
    covers.push(template.reportCover.replace('{{HISTORY_ROWS}}', rows).replace('{{NOTES_ROW}}', note));
  }
  return covers.join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
}

function reportBody(revision: Revision, preset: GeneralTolerancePreset | null, tools: ToolDefinition[], options: Fai007cOptions): string {
  const sampleRows = getReportSampleRows(revision);
  const blocks: Block[] = [];
  for (let start = 0; start < sampleRows; start += 4) for (const item of revision.items) blocks.push({ item, start, end: Math.min(start + 4, sampleRows) });
  const headers = reportHeaders(revision, preset, tools, !!options.legacyJudgment);
  let cursor = 0;
  const page = (first: boolean): string => {
    const capacity = first ? 6 : 10;
    const budget = first ? Math.max(120, 430 - headers.extraRows * 20) : 640;
    let used = 0;
    const rows: string[] = [];
    for (let index = 0; index < capacity; index++) {
      const block = blocks[cursor];
      const height = block ? blockHeight(block, preset, !!options.legacyJudgment, first) : first ? 67.2 : 63.2;
      if (index > 0 && used + height > budget) break;
      const slots = first ? template.firstRows : template.continuationRows;
      rows.push(renderBlock(slots.slice(index * 4, (index + 1) * 4), block?.item, preset, block, options, sampleRows > 4));
      used += height;
      if (block) cursor++;
    }
    return (first ? headers.first : headers.continuation) + rows.join('');
  };
  let body = template.beforeCover + reportCover(options) + template.beforeFirst + template.firstTable.replace('{{ROWS}}', page(true));
  const continued: string[] = [];
  while (cursor < blocks.length) continued.push(page(false));
  if (continued.length) body += template.beforeContinuation + template.continuationTable.replace('{{ROWS}}', continued.join(''));
  return body;
}

function resizeCell(cell: string, width: number, span = 1): string {
  const colSpan = span > 1 ? `<w:gridSpan w:val="${span}"/>` : '';
  return cell.replace(/<w:gridSpan\b[^>]*\/>/g, '')
    .replace(/<w:tcW\b[^>]*\/>/, `<w:tcW w:w="${width}" w:type="dxa"/>${colSpan}`);
}

function gridReportBody(revision: Revision, preset: GeneralTolerancePreset | null, tools: ToolDefinition[], options: Fai007cOptions, includeCover = true): string {
  const count = revision.batches[0]?.sampleCount ?? DEFAULT_SAMPLE_COUNT;
  const visible = Math.max(count, lastFilledGridSample(revision.items));
  const columns = SAMPLE_GRID_COLUMNS;
  const blocksPerItem = Math.ceil(visible / SAMPLE_GRID_CAPACITY);
  const { first, continuation, extraRows } = reportHeaders(revision, preset, tools, !!options.legacyJudgment, true);
  let itemIndex = 0;
  let blockIndex = 0;
  const page = (initial: boolean) => {
    const width = initial ? 7001 : 7089;
    const tableWidth = width + 3598;
    const widths = Array.from({ length: columns }, (_, index) => Math.floor(width * (index + 1) / columns) - Math.floor(width * index / columns));
    const cellPattern = /<w:tc(?=[ >])[^>]*>[\s\S]*?<\/w:tc>/g;
    const headers = (initial ? first : continuation).match(/<w:tr(?=[ >])[^>]*>[\s\S]*?<\/w:tr>/g) ?? [];
    const quantityCells = headers[2].match(cellPattern)!;
    const quantityRow = headers[2].replace(cellPattern, (_, i) => i === headers[2].indexOf(quantityCells[0])
      ? replaceCellText(quantityCells[0], 'Sample Q’TY 樣品數')
      : i === headers[2].indexOf(quantityCells[1]) ? replaceCellText(quantityCells[1], String(count)) : '');
    headers.splice(4, 0, quantityRow);
    const pageHeaders = headers.map(row => {
      const cells = row.match(cellPattern)!;
      const rightColumn = cells.length === 7 ? 2 : cells.length === 6 || cells.length === 2 ? 1 : cells.length - 1;
      const capped = cells.length === 1
        ? [resizeCell(cells[0], tableWidth, 3 + columns)]
        : [...cells.slice(0, rightColumn), resizeCell(cells[rightColumn], width, columns)];
      return row.replace(cellPattern, (_, offset) => offset === row.indexOf(cells[0]) ? capped.join('') : '');
    }).join('');
    const slots = initial ? template.firstRows : template.continuationRows;
    const budget = initial ? Math.max(120, 385 - extraRows * 20) : 595;
    let used = 0;
    const rows: string[] = [];
    for (let index = 0; itemIndex < revision.items.length; index++) {
      const [{ start, end }] = sampleGridBlocks(visible, blockIndex, 1);
      const block = { item: revision.items[itemIndex], start, end };
      const height = Math.max(82, blockHeight({ ...block, end: start + Math.min(4, end - start) }, preset, !!options.legacyJudgment, initial, true) + 22,
        isPinGauge(block.item.tool) ? 155 : 0);
      if (index > 0 && used + height > budget) break;
      const sourceRows = slots.slice(0, 4);
      const base = sourceRows;
      for (let row = 0; row < SAMPLE_GRID_ROWS; row++) {
        const { item, start, end } = block;
        const shape = base[row];
        const fixed = shape.cells.slice(0, 3).map((cell, col) => {
          if (row !== 0) return renderCell(cell, '');
          if (col === 0) return renderCell(cell, String(item.no), item.isKey, { tail: ['樣品', start + 1 === end ? String(end) : `${start + 1}–${end}`] });
          return renderCell(cell, col === 1 ? specificationText(item, preset, options.legacyJudgment) : item.tool);
        });
        const values = widths.map((size, column) => {
          const sample = gridSampleRow(start, row, column);
          const cell = shape.cells[column + 3];
          const value = sample < end ? sampleText(item, 0, sample, preset, !!options.legacyJudgment, true) : undefined;
          const text = value?.text ?? '';
          return resizeCell(renderCell(cell, text, false, { ...value, small: isPinGauge(item.tool) }), size);
        });
        rows.push(shape.row.replace('{{CELLS}}', fixed.concat(values).join('')));
      }
      used += height;
      if (++blockIndex === blocksPerItem) { blockIndex = 0; itemIndex++; }
    }
    const source = initial ? template.firstTable : template.continuationTable;
    const grid = source.match(/<w:gridCol\b[^>]*\/>/g)!.slice(0, 3).join('')
      + widths.map(size => `<w:gridCol w:w="${size}"/>`).join('');
    return source.replace(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/, `<w:tblGrid>${grid}</w:tblGrid>`)
      .replace('{{ROWS}}', pageHeaders + rows.join(''));
  };
  let body = (includeCover ? template.beforeCover + reportCover(options) + template.beforeFirst
    : '<w:p><w:r><w:br w:type="page"/></w:r></w:p>') + page(true);
  // Keep a single download within the server's document generation budget.
  let documentBytes = Buffer.byteLength(body);
  while (itemIndex < revision.items.length) {
    const next = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + page(false);
    documentBytes += Buffer.byteLength(next);
    if (documentBytes > 64 * 1024 * 1024) throw new GridWordSizeError('報告內容太大，無法產生單一 Word 檔。');
    body += next;
  }
  return body;
}

function replaceCellText(cell: string, value: string) {
  let first = true;
  return cell.replace(/(<w:t(?: [^>]*)?>)[\s\S]*?(<\/w:t>)/g, (_, start, end) => {
    const text = first ? escXml(value) : '';
    first = false;
    return start + text + end;
  });
}

interface PackedCase {
  column: number;
  start: number;
  end: number;
  width: number;
}

/** Pack consecutive portions of each case into the five available measurement columns. */
function packedReportBody(revision: Revision, preset: GeneralTolerancePreset | null, tools: ToolDefinition[], options: Fai007cOptions): string {
  const groups: PackedCase[][] = [];
  let group: PackedCase[] = [];
  let occupied = 0;
  for (const column of BATCH_COLUMNS) {
    const batch = revision.batches[column];
    const last = findLastFilledSample(revision.items, column);
    const hasTool = Object.values(revision.toolCodesByBatch ?? {}).some(values => values[column]?.trim());
    if (!batch?.batchNo.trim() && !batch?.date.trim() && !last && !hasTool && !batch?.sampleCount) continue;
    const count = Math.max(batch?.sampleCount ?? DEFAULT_SAMPLE_COUNT, last);
    for (let start = 0; start < count; start += SAMPLE_GRID_CAPACITY) {
      const end = start + Math.min(SAMPLE_GRID_CAPACITY, count - start);
      const width = Math.ceil((end - start) / SAMPLE_GRID_ROWS);
      if (occupied + width > SAMPLE_GRID_COLUMNS) { groups.push(group); group = []; occupied = 0; }
      group.push({column, start, end, width});
      occupied += width;
      if (occupied === SAMPLE_GRID_COLUMNS) { groups.push(group); group = []; occupied = 0; }
    }
  }
  if (group.length) groups.push(group);
  if (!groups.length) return reportBody(revision, preset, tools, options);
  const headers = reportHeaders(revision, preset, tools, !!options.legacyJudgment);
  const cellPattern = /<w:tc(?=[ >])[^>]*>[\s\S]*?<\/w:tc>/g;
  let result = template.beforeCover + reportCover(options);
  let bytes = Buffer.byteLength(result);
  let firstPage = true;
  for (const entries of groups) {
    let itemIndex = 0;
    while (itemIndex < revision.items.length) {
      const initial = itemIndex === 0;
      const fullWidth = initial ? 7001 : 7089;
      const widths = Array.from({length:5}, (_, index) => Math.floor(fullWidth*(index+1)/5)-Math.floor(fullWidth*index/5));
      const sourceHeaders = (initial ? headers.first : headers.continuation).match(/<w:tr(?=[ >])[^>]*>[\s\S]*?<\/w:tr>/g) ?? [];
      const caseRow = sourceHeaders[2];
      const caseCells = caseRow.match(cellPattern) ?? [];
      let caseCellIndex = 0;
      const quantityRow = caseRow.replace(cellPattern, cell => {
        const index = caseCellIndex++;
        return replaceCellText(cell, index === 0 ? 'Sample Q’TY 樣品數' : String(revision.batches[index-1]?.sampleCount ?? ''));
      });
      if (caseCells.length === 6) sourceHeaders.splice(4, 0, quantityRow);
      const renderedHeaders = sourceHeaders.map(row => {
        const cells = row.match(cellPattern) ?? [];
        if (cells.length === 1) return row.replace(cellPattern, resizeCell(cells[0], 3598 + fullWidth, 8));
        if (cells.length === 2 || cells.length === 4) {
          const last = cells.length - 1;
          const output = [...cells.slice(0, last), resizeCell(cells[last], fullWidth, 5)];
          return row.replace(cellPattern, (_, offset) => offset === row.indexOf(cells[0]) ? output.join('') : '');
        }
        const fixed = cells.length - 5;
        if (fixed !== 1 && fixed !== 2) return row;
        const output = cells.slice(0, fixed);
        let position = 0;
        for (const entry of entries) {
          const cellWidth = widths.slice(position, position + entry.width).reduce((sum,value) => sum+value,0);
          output.push(resizeCell(cells[fixed + entry.column], cellWidth, entry.width));
          position += entry.width;
        }
        while (position < 5) {
          const blank = replaceCellText(cells[fixed + position].replace(/<w:tr2bl\b[^>]*\/>/g,''), '');
          output.push(resizeCell(blank, widths[position]));
          position++;
        }
        return row.replace(cellPattern, (_, offset) => offset === row.indexOf(cells[0]!) ? output.join('') : '');
      }).join('');
      const slots = initial ? template.firstRows : template.continuationRows;
      const budget = initial ? Math.max(120, 430 - headers.extraRows * 20) : 640;
      const renderedItems: string[] = [];
      let used = 0;
      for (let i = 0; itemIndex < revision.items.length; i++) {
        const item = revision.items[itemIndex];
        let height = Math.max(67, isPinGauge(item.tool) ? 155 : 0);
        for (const entry of entries) for (let row=entry.start; row<entry.end; row++) {
          const value=sampleText(item,entry.column,row,preset,!!options.legacyJudgment).text;
          const lines=value.split(/\r?\n/).reduce((n,line)=>n+Math.max(1,Math.ceil(textWidth(line,isPinGauge(item.tool)?8:12)/60)),0);
          height=Math.max(height, lines*(isPinGauge(item.tool)?9:14)*4+8);
        }
        if (i > 0 && used + height > budget) break;
        const sourceRows = slots.slice(0,4);
        for (let row=0;row<SAMPLE_GRID_ROWS;row++) {
          const shape=sourceRows[row];
          const fixed=shape.cells.slice(0,3).map((cell,col) => {
            if(row) return renderCell(cell,'');
            if(col===0) return renderCell(cell,String(item.no),item.isKey);
            return renderCell(cell,col===1?specificationText(item,preset,options.legacyJudgment):item.tool);
          });
          const data:string[]=[];
          let position=0;
          for(const entry of entries) for(let sub=0;sub<entry.width;sub++) {
            const sample=entry.start+sub*SAMPLE_GRID_ROWS+row;
            const value=sample<entry.end?sampleText(item,entry.column,sample,preset,!!options.legacyJudgment):{text:'',color:'000000',bold:false};
            data.push(resizeCell(renderCell(shape.cells[position+3],value.text,false,{...value,small:isPinGauge(item.tool)}),widths[position]));
            position++;
          }
          while(position<5) {data.push(resizeCell(renderCell(shape.cells[position+3],''),widths[position]));position++;}
          renderedItems.push(shape.row.replace('{{CELLS}}',fixed.concat(data).join('')));
        }
        itemIndex++;
        used+=height;
      }
      // Keep the unused space as editable blank inspection rows, like the 007C form.
      // Leave space for Word's final paragraph and page break.
      while (used + 67 <= budget - 67) {
        for (const shape of slots.slice(0, SAMPLE_GRID_ROWS)) {
          const fixed = shape.cells.slice(0, 3).map(cell => renderCell(cell, ''));
          const data = widths.map((width, index) =>
            resizeCell(renderCell(shape.cells[index + 3], ''), width));
          renderedItems.push(shape.row.replace('{{CELLS}}', fixed.concat(data).join('')));
        }
        used += 67;
      }
      const source=initial?template.firstTable:template.continuationTable;
      const grid=source.match(/<w:gridCol\b[^>]*\/>/g)!.slice(0,3).join('')+
        widths.map(width=>`<w:gridCol w:w="${width}"/>`).join('');
      const table=source.replace(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/,`<w:tblGrid>${grid}</w:tblGrid>`)
        .replace('{{ROWS}}',renderedHeaders+renderedItems.join(''));
      const next=(firstPage?template.beforeFirst:'<w:p><w:r><w:br w:type="page"/></w:r></w:p>')+table;
      bytes+=Buffer.byteLength(next);
      if(bytes>64*1024*1024) throw new GridWordSizeError('報告內容太大，無法產生單一 Word 檔。');
      result+=next;
      firstPage=false;
    }
  }
  return result;
}

/** Uses the original 3420A1114 007C Word XML, not a recreated approximation. */
export function buildFai007cDocx(
  part: Part, revision: Revision, preset: GeneralTolerancePreset | null, tools: ToolDefinition[] = STANDARD_INSPECTION_TOOLS, options: Fai007cOptions = {},
): Buffer {
  const replace = (value: string): string => value
    .replaceAll('{{PART}}', escXml(part.partName)).replaceAll('{{DRAWING}}', escXml(part.drawingNo))
    .replaceAll('{{MOLD}}', escXml(formatMoldList(moldsForRevision(revision)) || options.moldNo || revision.moldNo || ''))
    .replaceAll('{{CAVITIES}}', escXml(formatMoldCavities(moldsForRevision(revision)) || options.moldCave || revision.moldCave || ''));
  const firstRows = template.firstHeaders.join('') + Array.from({ length: template.firstPageCapacity }, (_, index) =>
    renderBlock(template.firstRows.slice(index * 4, (index + 1) * 4), revision.items[index], preset)).join('');
  let body = template.beforeCover + template.cover + template.beforeFirst + template.firstTable.replace('{{ROWS}}', firstRows);
  const continued: string[] = [];
  for (let start = template.firstPageCapacity; start < revision.items.length; start += template.continuationCapacity) {
    continued.push(template.continuationHeaders.join(''));
    for (let index = 0; index < template.continuationCapacity; index++) {
      continued.push(renderBlock(template.continuationRows.slice(index * 4, (index + 1) * 4), revision.items[start + index], preset));
    }
  }
  if (continued.length) body += template.beforeContinuation + template.continuationTable.replace('{{ROWS}}', continued.join(''));
  if (options.sampleGrid) body = gridReportBody(revision, preset, tools, options);
  else if (options.measurementReport) body = packedReportBody(revision, preset, tools, options);
  let imageId = 100;
  const document = replace(template.documentStart + body + template.documentEnd)
    .replace(/(<wp:docPr\b[^>]*\bid=")[^"]+"/g, (_match, prefix) => `${prefix}${imageId++}"`)
    .replace(/(<v:shape\b[^>]*\bid=")[^"]+"/g, (_match, prefix) => `${prefix}_x0000_i${imageId++}"`);
  const parts = Object.entries(template.parts).map(([name, data]) => ({ name, data: Buffer.from(data, 'base64') }));
  const metadata: WordStandardMetadata = { schema: 1,
    currentEcNums: (revision.ecSymbols ?? []).filter((symbol) => symbol.isCurrentChange).map((symbol) => symbol.num),
    items: revision.items.map((item) => {
      const old = previousData(item);
      const current = parseAndComputeSpec(item.spec, preset, options.legacyJudgment).displaySpec;
      const previous = old?.spec ? parseAndComputeSpec(old.spec, preset, options.legacyJudgment).displaySpec : '';
      return { no: item.no, spec: current, tool: item.tool,
        visibleSpecification: specificationText(item, preset, options.legacyJudgment),
        marks: { revSymbol: item.revSymbol, ecNums: item.ecNums, isChanged: item.isChanged },
        ...(old?.spec && { change: { previousSpec: previous, previousTool: old.tool,
          symbol: item.ecNums[0] ?? '', note: old.note ?? '' } }),
      };
    }),
  };
  const relationships = parts.find((part) => part.name === 'word/_rels/document.xml.rels')!;
  relationships.data = Buffer.from(relationships.data.toString('utf8').replace('</Relationships>',
    '<Relationship Id="rIdFaiStandard" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="../customXml/fai-standard.xml"/></Relationships>'));
  parts.push({ name: 'customXml/fai-standard.xml', data: Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?><faiStandard xmlns="urn:kst:fai:standard">${escXml(JSON.stringify(metadata))}</faiStandard>`, 'utf8') });
  parts.push({ name: 'word/document.xml', data: Buffer.from(document, 'utf8') });
  return buildZipBuffer(parts);
}
