import { BATCH_COLUMNS, readSample } from '@/lib/batchSamples';
import { wCell } from '@/lib/exportDocxXml';
import { specificationForBatch, usesVisualEntry } from '@/lib/reportLayout';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import type { GeneralTolerancePreset, Revision } from '@/types/fai';
import { formatPinGaugeSample } from '@/lib/pinGauge';

export function wRow(cells: string[], height = 340, isHeader = false): string {
  const hdr = isHeader ? '<w:tblHeader/>' : '';
  return `<w:tr><w:trPr>${hdr}<w:trHeight w:val="${height}"/></w:trPr>${cells.join('')}</w:tr>`;
}

export function buildDocxMeasurementRows(
  rev: Revision,
  preset: GeneralTolerancePreset | null | undefined,
  start: number,
  end: number,
  legacyJudgment = false,
): string[] {
  const rows: string[] = [];
  for (let i = 0; i < rev.items.length; i++) {
    const item = rev.items[i];
    const parsed = parseAndComputeSpec(item.spec, preset, legacyJudgment);
    const change = item.importedSpecChange;
    const batchSpecs = BATCH_COLUMNS.map((column) => {
      const spec = specificationForBatch(item, column);
      return spec === item.spec ? parsed : parseAndComputeSpec(spec, preset, legacyJudgment);
    });
    const isLastItem = i === rev.items.length - 1;
    for (let row = start; row < end; row++) {
      const vMerge = row === start ? 'restart' : 'continue';
      const cells = [
        wCell({
          vMerge,
          width: 800,
          boxedNumber: item.isKey ? item.no : undefined,
          text: item.isKey ? undefined : String(item.no),
          subText: item.isKey ? undefined : item.revSymbol,
          boxedSuffix: item.revSymbol || '',
          thickLeftBorder: true,
          thickBottomBorder: isLastItem,
        }),
        wCell({ vMerge, width: 1900, text: parsed.displaySpec,
          subText: change ? ['設變前 ' + change.previousSpec, change.note].filter(Boolean).join(' ') : undefined,
          align: 'left', thickBottomBorder: isLastItem }),
        wCell({ vMerge, width: 1000, text: item.tool, thickBottomBorder: isLastItem }),
      ];
      for (const col of BATCH_COLUMNS) {
        const value = readSample(item.samples, col, row);
        const status = evaluateMeasurement(value, batchSpecs[col], usesVisualEntry(item), legacyJudgment, item.tool);
        cells.push(wCell({
          width: 1260,
          text: formatPinGaugeSample(value, batchSpecs[col]),
          color: status === 'NG' ? 'CC0000' : status === 'INVALID' ? '92400E' : '000000',
          bold: status === 'NG' || status === 'INVALID',
          thickRightBorder: col === BATCH_COLUMNS.length - 1,
          thickBottomBorder: isLastItem && row === end - 1,
        }));
      }
      rows.push(wRow(cells, item.tool === 'P' && row === start ? 520 : 300));
    }
  }
  return rows;
}
