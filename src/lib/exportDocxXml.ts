import fs from 'node:fs';
import path from 'node:path';
import { buildZipBuffer, type ZipEntryInput } from '@/lib/zipBuilder';

export const DOCX_FONT_XML =
  '<w:rFonts w:ascii="Arial" w:eastAsia="新細明體" w:hAnsi="Arial" w:cs="Arial"/>';

export function escXml(str: string): string {
  return String(str ?? '')
    .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface CellOptions {
  text?: string;
  subText?: string;
  width?: number;
  gridSpan?: number;
  vMerge?: 'restart' | 'continue';
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  color?: string;
  subColor?: string;
  fontSizeHalfPt?: number;
  subSizeHalfPt?: number;
  boxedNumber?: number;
  boxedSuffix?: string;
  slashRightToLeft?: boolean;
  noRightBorder?: boolean;
  noLeftBorder?: boolean;
  thickTopBorder?: boolean;
  thickBottomBorder?: boolean;
  thickLeftBorder?: boolean;
  thickRightBorder?: boolean;
}

function buildTcBordersXml(opts: CellOptions): string {
  const {
    slashRightToLeft,
    noRightBorder,
    noLeftBorder,
    thickTopBorder,
    thickBottomBorder,
    thickLeftBorder,
    thickRightBorder,
  } = opts;
  if (
    !slashRightToLeft &&
    !noRightBorder &&
    !noLeftBorder &&
    !thickTopBorder &&
    !thickBottomBorder &&
    !thickLeftBorder &&
    !thickRightBorder
  ) {
    return '';
  }
  const std = 'w:val="single" w:sz="6" w:space="0" w:color="000000"';
  const thick = 'w:val="single" w:sz="12" w:space="0" w:color="000000"';
  const top = thickTopBorder ? `<w:top ${thick}/>` : `<w:top ${std}/>`;
  const left = noLeftBorder ? '<w:left w:val="nil"/>' : thickLeftBorder ? `<w:left ${thick}/>` : `<w:left ${std}/>`;
  const bottom = thickBottomBorder ? `<w:bottom ${thick}/>` : `<w:bottom ${std}/>`;
  const right = noRightBorder ? '<w:right w:val="nil"/>' : thickRightBorder ? `<w:right ${thick}/>` : `<w:right ${std}/>`;
  const tr2bl = slashRightToLeft ? `<w:tr2bl ${std}/>` : '';
  return `<w:tcBorders>${top}${left}${bottom}${right}${tr2bl}</w:tcBorders>`;
}

export function wCell(opts: CellOptions): string {
  const {
    text = '',
    subText = '',
    width = 1200,
    gridSpan = 1,
    vMerge,
    align = 'center',
    bold = false,
    color = '000000',
    subColor = '555555',
    fontSizeHalfPt = 20,
    subSizeHalfPt = 16,
    boxedNumber,
    boxedSuffix = '',
  } = opts;

  const tcPr = [`<w:tcW w:w="${width}" w:type="dxa"/>`];
  if (gridSpan > 1) tcPr.push(`<w:gridSpan w:val="${gridSpan}"/>`);
  if (vMerge === 'restart') tcPr.push('<w:vMerge w:val="restart"/>');
  else if (vMerge === 'continue') tcPr.push('<w:vMerge/>');
  const bordersXml = buildTcBordersXml(opts);
  if (bordersXml) tcPr.push(bordersXml);
  tcPr.push('<w:vAlign w:val="center"/>');

  if (vMerge === 'continue') {
    return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr><w:p><w:pPr><w:spacing w:before="10" w:after="10"/><w:rPr>${DOCX_FONT_XML}<w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr></w:pPr></w:p></w:tc>`;
  }

  if (boxedNumber !== undefined) {
    const suffixXml = boxedSuffix
      ? `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="10" w:after="10"/></w:pPr><w:r><w:rPr>${DOCX_FONT_XML}<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t>${escXml(boxedSuffix)}</w:t></w:r></w:p>`
      : '';
    return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr>${DOCX_FONT_XML}<w:b/><w:sz w:val="22"/><w:szCs w:val="22"/><w:bdr w:val="single" w:sz="8" w:space="2" w:color="000000"/></w:rPr><w:t xml:space="preserve">${escXml(String(boxedNumber))}</w:t></w:r></w:p>${suffixXml}</w:tc>`;
  }

  const sz = Math.max(16, fontSizeHalfPt);
  const subSz = Math.max(16, subSizeHalfPt);
  const pMain = `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:before="15" w:after="15"/></w:pPr><w:r><w:rPr>${DOCX_FONT_XML}${bold ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${escXml(text)}</w:t></w:r></w:p>`;
  const pSub = subText
    ? `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:before="10" w:after="10"/></w:pPr><w:r><w:rPr>${DOCX_FONT_XML}<w:color w:val="${subColor}"/><w:sz w:val="${subSz}"/><w:szCs w:val="${subSz}"/></w:rPr><w:t xml:space="preserve">${escXml(subText)}</w:t></w:r></w:p>`
    : '';
  return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr>${pMain}${pSub}</w:tc>`;
}

export function wLogoCell(width: number, gridSpan: number, hasLogo: boolean, drawingId = 1): string {
  const borders = buildTcBordersXml({
    noRightBorder: true,
    thickTopBorder: true,
    thickLeftBorder: true,
    thickBottomBorder: true,
  });
  const tcPr = `<w:tcW w:w="${width}" w:type="dxa"/><w:gridSpan w:val="${gridSpan}"/>${borders}<w:vAlign w:val="center"/>`;
  if (!hasLogo) {
    return `<w:tc><w:tcPr>${tcPr}</w:tcPr><w:p><w:pPr><w:rPr>${DOCX_FONT_XML}<w:sz w:val="20"/></w:rPr></w:pPr></w:p></w:tc>`;
  }
  const cx = 846000;
  const cy = 405375;
  return `<w:tc><w:tcPr>${tcPr}</w:tcPr><w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${drawingId}" name="KstLogo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${drawingId - 1}" name="kst_logo.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:tc>`;
}

export function loadKstLogoBuffer(): Buffer | null {
  const logoPath = path.join(process.cwd(), 'assets', 'kst_logo.jpg');
  if (!fs.existsSync(logoPath)) return null;
  try {
    return fs.readFileSync(logoPath);
  } catch {
    return null;
  }
}

export function buildFooterXml(docCode = 'SRU-13-030-007C'): string {
  const rPr = `<w:rPr>${DOCX_FONT_XML}<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>`;
  const fld = (instr: string, fallback: string) =>
    `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${rPr}<w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    `<w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r>` +
    `<w:r>${rPr}<w:t>${fallback}</w:t></w:r>` +
    `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:tabs><w:tab w:val="center" w:pos="5000"/></w:tabs><w:spacing w:before="40" w:after="0"/></w:pPr>
    <w:r>${rPr}<w:t xml:space="preserve">${escXml(docCode)}</w:t></w:r>
    <w:r>${rPr}<w:tab/></w:r>
    <w:r>${rPr}<w:t xml:space="preserve">Page:  </w:t></w:r>
    ${fld('PAGE', '1')}
    <w:r>${rPr}<w:t xml:space="preserve">/</w:t></w:r>
    ${fld('NUMPAGES', '1')}
  </w:p>
</w:ftr>`;
}

export function packageDocxBuffer(documentXml: string, logoBuf: Buffer | null): Buffer {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
  <Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
  ${logoBuf ? '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/kst_logo.jpg"/>' : ''}
</Relationships>`;

  const settingsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:updateFields w:val="true"/>
</w:settings>`;

  const entries: ZipEntryInput[] = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') },
    { name: 'word/footer1.xml', data: Buffer.from(buildFooterXml(), 'utf8') },
    { name: 'word/settings.xml', data: Buffer.from(settingsXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(docRels, 'utf8') },
  ];
  if (logoBuf) {
    entries.push({ name: 'word/media/kst_logo.jpg', data: logoBuf });
  }
  return buildZipBuffer(entries);
}
