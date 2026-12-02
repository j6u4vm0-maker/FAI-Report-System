import fs from 'node:fs';
import path from 'node:path';
import { buildZipBuffer, type ZipEntryInput } from '@/lib/zipBuilder';
import { escXml, wCell, wLogoCell } from '@/lib/exportDocxXml';
import { wRow } from '@/lib/exportDocxMeasurements';
import { evaluateMeasurement, parseAndComputeSpec } from '@/lib/measurementJudgment';
import { formatPinGaugeSample } from '@/lib/pinGauge';
import type { PpapDocument } from '@/lib/ppap';

type Drawing = { data: string; width: number; height: number };
const p = (value: string, bold = false, size = 20) => `<w:p><w:pPr><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="新細明體"/>${bold ? '<w:b/>' : ''}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${escXml(value)}</w:t></w:r></w:p>`;
const table = (rows: string[], widths: number[]) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map((side) => `<w:${side} w:val="single" w:sz="5"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`;
const breakPage = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
function picture(index: number, width: number, height: number, first: boolean) {
  const cx = 5100000;
  const cy = Math.min(first ? 3200000 : 6500000, Math.round(cx * height / width));
  return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${index + 1}" name="PPAP Drawing ${index + 1}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${index + 1}" name="drawing${index}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdDrawing${index}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

export function buildPpapDocx(doc: PpapDocument, drawings: Drawing[]): Buffer {
  const logoPath = path.join(process.cwd(), 'assets', 'kst_logo.jpg');
  const logo = fs.existsSync(logoPath) ? fs.readFileSync(logoPath) : null;
  const meta = [
    ['測試日期 Test Date', doc.testDate], ['測試項目 Test Items', '1.尺寸量測 Size Measurement'],
    ['測試品名 Item No.', doc.partName], ['樣品數 Sample Q’TY', '5 PCS'],
    ['測試標準／版次／發行日期 Test standards / Rev. / Date', `${doc.drawingNo} / ${doc.revisionCode} / ${doc.standardDate}`],
    ['試驗條件 Test Conditions', doc.conditions], ['判定標準 Judgement Standard', doc.judgmentStandard || doc.drawingNo],
    ['測試儀器 Test Equipment', doc.equipment],
  ];
  const content: string[] = [table([wRow([wLogoCell(2200, 1, Boolean(logo)), wCell({ text: '試驗報告 / Test Report', width: 7400, bold: true, fontSizeHalfPt: 32 })], 650)], [2200, 7400]), p(`報告編號 Report No.：${doc.reportNo}`, false, 21),
    table(meta.map(([label, value]) => wRow([wCell({ text: label, width: 3600, align: 'left' }), wCell({ text: value, width: 6000, align: 'left' })], 400)), [3600, 6000])];
  drawings.forEach((drawing, index) => { if (index) content.push(breakPage); content.push(picture(index, drawing.width, drawing.height, index === 0)); });
  content.push(breakPage, table([wRow([wLogoCell(2200, 1, Boolean(logo), 100), wCell({ text: '試驗報告 / Test Report', width: 7400, bold: true, fontSizeHalfPt: 30 })], 650)], [2200, 7400]), p(`報告編號 Report No.：${doc.reportNo}`),
    p('PPAP 尺寸量測結果記錄表 / PPAP Dimension Measurement Report', true, 24));
  const identity = [
    ['組織／供應商 Organization / Supplier', doc.supplier], ['零組件編號 Part / Component No.', doc.partName],
    ['零組件名稱 Part / Component Name', doc.componentName], ['設計變更記錄 Design Change', doc.designChange],
    ['工程變更文件 Engineering Change', doc.engineeringChange], ['檢驗單位 Inspection Division', doc.division],
  ];
  content.push(table(identity.map(([label, value]) => wRow([wCell({ text: label, width: 3600, align: 'left' }), wCell({ text: value, width: 6000, align: 'left' })], 300)), [3600, 6000]));
  const widths = [470, 1250, 780, 780, 580, 650, 4300, 420, 420];
  const headers = ['項目 Item', '尺寸／規格 Dimension', '+公差 +Tol.', '-公差 -Tol.', '穴數 Cavity', '測試數量 QTY', '組織量測結果 Measurement Result (Data)', 'OK', 'NOT OK'];
  const rows = [wRow(headers.map((h, i) => wCell({ text: h, width: widths[i], bold: true, fontSizeHalfPt: 16 })), 550, true)];
  for (const item of doc.items) {
    const spec = parseAndComputeSpec(item.spec, null);
    const judgments = item.samples.map((value) => evaluateMeasurement(value, spec, item.tool === 'E', false, item.tool));
    const ng = judgments.includes('NG');
    const complete = item.tool === 'P' ? judgments[0] === 'OK' || judgments[0] === 'NG' : judgments.every((result) => result === 'OK' || result === 'NG');
    const result = (item.tool === 'P' ? item.samples.slice(0, 1) : item.samples).map((value) => formatPinGaugeSample(value, spec).replace(/\n/g, ', ')).join(', ');
    const cells = [String(item.no), String(spec.nominal ?? item.spec), spec.plusTol === null ? '' : `+${spec.plusTol.toFixed(2)}`,
      spec.minusTol === null ? '' : `-${spec.minusTol.toFixed(2)}`, item.cavity || '1', '5', result,
      complete && !ng ? 'X' : '', ng ? 'X' : ''];
    rows.push(wRow(cells.map((value, i) => wCell({ text: value, width: widths[i], fontSizeHalfPt: i === 6 ? 17 : 18,
      color: ng && (i === 6 || i === 8) ? 'CC0000' : '000000', bold: ng && (i === 6 || i === 8) })), 400));
  }
  content.push(table(rows, widths), p(`簽名 Signature：${doc.signature}     職稱 Position：${doc.position}     日期 Date：${doc.signedDate}`));
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${content.join('')}<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="800" w:right="800" w:bottom="800" w:left="800" w:footer="400"/><w:pgNumType w:start="3"/></w:sectPr></w:body></w:document>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${p('SRU-08-014-005A     Page: ', false, 18).replace('</w:p>', '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>')}</w:ftr>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${drawings.map((_, i) => `<Relationship Id="rIdDrawing${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/drawing${i}.png"/>`).join('')}${logo ? '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/kst_logo.jpg"/>' : ''}</Relationships>`;
  const entries: ZipEntryInput[] = [
    { name: '[Content_Types].xml', data: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`) },
    { name: '_rels/.rels', data: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`) },
    { name: 'word/document.xml', data: Buffer.from(documentXml) }, { name: 'word/footer1.xml', data: Buffer.from(footer) },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(rels) },
    ...drawings.map((drawing, i) => ({ name: `word/media/drawing${i}.png`, data: Buffer.from(drawing.data, 'base64') })),
  ];
  if (logo) entries.push({ name: 'word/media/kst_logo.jpg', data: logo });
  return buildZipBuffer(entries);
}
