import { buildZipBuffer, type ZipEntryInput } from '@/lib/zipBuilder';
import { wCell } from '@/lib/exportDocxXml';
import { judgeFaiFaaRow, type FaiFaaRow } from '@/lib/faiFaaJudgment';

const widths = [480, 1190, 850, 850, 640, 740, 3820, 430, 500];
const headers = ['項目 Item', '尺寸／規格 Dimension', '+公差 +Tol.', '-公差 -Tol.', '穴數 Cavity', '測試數量 QTY', '組織量測結果 Measurement Result (Data)', 'OK', 'NOT OK'];
const rowXml = (cells: string[], header = false) => `<w:tr><w:trPr>${header ? '<w:tblHeader/>' : ''}<w:trHeight w:val="${header ? 620 : 450}"/></w:trPr>${cells.join('')}</w:tr>`;

export function buildFaiFaaDocx(rows: FaiFaaRow[]): Buffer {
  const tableRows = [rowXml(headers.map((text, index) => wCell({ text, width: widths[index], bold: true, fontSizeHalfPt: 17 })), true)];
  for (const row of rows) {
    const judgment = judgeFaiFaaRow(row);
    const ng = judgment.status === 'NG';
    const values = [row.item, row.dimension, row.plusTol, row.minusTol, row.cavity, row.quantity, row.results, judgment.status === 'OK' ? 'X' : '', ng ? 'X' : ''];
    tableRows.push(rowXml(values.map((text, index) => wCell({ text, width: widths[index], fontSizeHalfPt: index === 6 ? 18 : 19, color: ng && (index === 6 || index === 8) ? 'CC0000' : '000000', bold: ng && (index === 6 || index === 8) }))));
  }
  const title = '<w:p><w:pPr><w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="新細明體"/><w:b/><w:sz w:val="26"/></w:rPr><w:t>FAI/FAA 尺寸量測結果記錄表 / Dimension Measurement Report</w:t></w:r></w:p>';
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="5"/>`).join('');
  const table = `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((sum, width) => sum + width, 0)}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${tableRows.join('')}</w:tbl>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${title}${table}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="800" w:right="700" w:bottom="800" w:left="700"/></w:sectPr></w:body></w:document>`;
  const entries: ZipEntryInput[] = [
    { name: '[Content_Types].xml', data: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>') },
    { name: '_rels/.rels', data: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') },
    { name: 'word/document.xml', data: Buffer.from(documentXml) },
  ];
  return buildZipBuffer(entries);
}

export function safeFaiFaaRows(value: unknown): FaiFaaRow[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 200) return null;
  const keys: (keyof FaiFaaRow)[] = ['id', 'item', 'dimension', 'plusTol', 'minusTol', 'cavity', 'quantity', 'results'];
  if (!value.every((row) => row && keys.every((key) => typeof row[key] === 'string' && row[key].length <= 500))) return null;
  return value as FaiFaaRow[];
}

export function validateFaiFaaRows(rows: FaiFaaRow[]): string | null {
  for (const [index, row] of rows.entries()) {
    const status = judgeFaiFaaRow(row).status;
    if (status !== 'OK' && status !== 'NG') return `第 ${index + 1} 項尚未完成或格式有誤。`;
  }
  return null;
}
