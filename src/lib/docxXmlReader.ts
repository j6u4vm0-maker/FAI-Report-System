import type { WordStandardMetadata } from '@/lib/faiWordImport';
import { listZipEntries, readZipEntryBuffer } from '@/lib/zipReader';

export interface RawWordDocumentData {
  tables: Array<{ rows: string[][]; keyRows: boolean[] }>;
  paragraphs: string[];
  standardMetadata: WordStandardMetadata | null;
}

const MAX_XML_DOC_BYTES = 8 * 1024 * 1024;
const MAX_CUSTOM_XML_BYTES = 1 * 1024 * 1024;
const MAX_CUSTOM_XML_ENTRIES = 32;

function decodeXmlEntities(raw: string): string {
  return raw.replace(/&(#x[\da-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (full, token: string) => {
    if (token === 'amp') return '&';
    if (token === 'lt') return '<';
    if (token === 'gt') return '>';
    if (token === 'quot') return '"';
    if (token === 'apos') return "'";
    if (token.startsWith('#x')) {
      const code = Number.parseInt(token.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (token.startsWith('#')) {
      const code = Number.parseInt(token.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return full;
  });
}

function getAttr(attrs: string, localName: string): string {
  const re = new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${localName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const match = re.exec(attrs);
  return decodeXmlEntities((match?.[1] ?? match?.[2] ?? '').trim());
}

function assertNoDtd(xml: string): void {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new Error('不允許含 DTD 或外部實體宣告的 Word XML。');
  }
}

function parseStandardMetadata(xml: string): WordStandardMetadata | null {
  assertNoDtd(xml);
  const rootMatch = /<([\w-]+:)?faiStandard\b([^>]*)>([\s\S]*?)<\/\1faiStandard>/i.exec(xml);
  if (!rootMatch) return null;
  if (!rootMatch[2].includes('urn:kst:fai:standard')) return null;
  try {
    return JSON.parse(decodeXmlEntities(rootMatch[3])) as WordStandardMetadata;
  } catch {
    return null;
  }
}

export function parseDocumentXml(xml: string): Omit<RawWordDocumentData, 'standardMetadata'> {
  assertNoDtd(xml);
  const tables: Array<{ rows: string[][]; keyRows: boolean[] }> = [];
  const bodyParagraphs: string[] = [];
  const stack: string[] = [];

  let activeTable: { rows: string[][]; keyRows: boolean[] } | null = null;
  let activeRow: string[] | null = null;
  let activeCellIndex = -1;
  let activeCellParagraphs: string[] = [];
  let activeCellSegments: string[] = [];
  let activeCellHasBoxedNum = false;
  let activeRunHasDigit = false;
  let activeRunHasBorder = false;
  let inTopLevelPara = false;
  let topLevelParaTexts: string[] = [];
  let inWt = false;
  let wtBuffer = '';

  const len = xml.length;
  let pos = 0;

  const exactPath = (...parts: string[]): boolean => {
    if (stack.length !== parts.length) return false;
    for (let i = 0; i < parts.length; i++) {
      if (stack[i] !== parts[i]) return false;
    }
    return true;
  };

  while (pos < len) {
    const lt = xml.indexOf('<', pos);
    if (lt < 0) break;
    if (lt > pos && inWt) {
      wtBuffer += decodeXmlEntities(xml.slice(pos, lt));
    }
    if (xml.startsWith('<!--', lt)) {
      const commentEnd = xml.indexOf('-->', lt + 4);
      pos = commentEnd < 0 ? len : commentEnd + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const cdataEnd = xml.indexOf(']]>', lt + 9);
      if (inWt) wtBuffer += xml.slice(lt + 9, cdataEnd < 0 ? len : cdataEnd);
      pos = cdataEnd < 0 ? len : cdataEnd + 3;
      continue;
    }
    const gt = xml.indexOf('>', lt + 1);
    if (gt < 0) break;
    const tagContent = xml.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!tagContent || tagContent.startsWith('?') || tagContent.startsWith('!')) continue;

    const isClose = tagContent.startsWith('/');
    const selfClose = !isClose && tagContent.endsWith('/');
    const rawName = (isClose ? tagContent.slice(1) : selfClose ? tagContent.slice(0, -1) : tagContent)
      .split(/[\s/]/, 1)[0];
    const colon = rawName.indexOf(':');
    const prefix = colon >= 0 ? rawName.slice(0, colon) : '';
    const local = colon >= 0 ? rawName.slice(colon + 1) : rawName;
    const attrs = isClose || selfClose ? tagContent.slice(rawName.length, selfClose ? -1 : undefined) : tagContent.slice(rawName.length);
    const isWordTag = !prefix || prefix === 'w';

    if (isClose) {
      if (isWordTag && local === 't' && inWt) {
        inWt = false;
        if (inTopLevelPara) topLevelParaTexts.push(wtBuffer);
        if (activeRow !== null && stack.length >= 6 && stack[4] === 'tc') {
          activeCellSegments.push(wtBuffer);
          if (exactPath('document', 'body', 'tbl', 'tr', 'tc', 'p', 'r', 't') && /\d/.test(wtBuffer)) {
            activeRunHasDigit = true;
          }
        }
        wtBuffer = '';
      } else if (isWordTag && local === 'r' && activeCellIndex === 0 && exactPath('document', 'body', 'tbl', 'tr', 'tc', 'p', 'r')) {
        if (activeRunHasDigit && activeRunHasBorder) activeCellHasBoxedNum = true;
      } else if (isWordTag && local === 'p') {
        if (inTopLevelPara && exactPath('document', 'body', 'p')) {
          const joined = topLevelParaTexts.join('');
          if (joined.trim()) bodyParagraphs.push(joined);
          inTopLevelPara = false;
          topLevelParaTexts = [];
        } else if (activeRow !== null && exactPath('document', 'body', 'tbl', 'tr', 'tc', 'p')) {
          activeCellParagraphs.push(activeCellSegments.join(''));
          activeCellSegments = [];
        }
      } else if (isWordTag && local === 'tc' && activeRow !== null && exactPath('document', 'body', 'tbl', 'tr', 'tc')) {
        activeRow.push(activeCellParagraphs.join('\n').trim());
        activeCellParagraphs = [];
      } else if (isWordTag && local === 'tr' && activeTable && exactPath('document', 'body', 'tbl', 'tr')) {
        activeTable.rows.push(activeRow ?? []);
        activeTable.keyRows.push(activeCellHasBoxedNum);
        activeRow = null;
      } else if (isWordTag && local === 'tbl' && activeTable && exactPath('document', 'body', 'tbl')) {
        tables.push(activeTable);
        activeTable = null;
      }
      if (stack.at(-1) === local) stack.pop();
      continue;
    }

    if (!selfClose) stack.push(local);

    if (!isWordTag) continue;
    if (local === 'tbl' && !selfClose && exactPath('document', 'body', 'tbl')) {
      activeTable = { rows: [], keyRows: [] };
    } else if (local === 'tr' && !selfClose && activeTable && exactPath('document', 'body', 'tbl', 'tr')) {
      activeRow = [];
      activeCellIndex = -1;
      activeCellHasBoxedNum = false;
    } else if (local === 'tc' && !selfClose && activeRow !== null && exactPath('document', 'body', 'tbl', 'tr', 'tc')) {
      activeCellIndex++;
      activeCellParagraphs = [];
      activeCellSegments = [];
    } else if (local === 'p' && !selfClose) {
      if (exactPath('document', 'body', 'p')) {
        inTopLevelPara = true;
        topLevelParaTexts = [];
      } else if (activeRow !== null && exactPath('document', 'body', 'tbl', 'tr', 'tc', 'p')) {
        activeCellSegments = [];
      }
    } else if (local === 'r' && !selfClose && activeCellIndex === 0 && exactPath('document', 'body', 'tbl', 'tr', 'tc', 'p', 'r')) {
      activeRunHasDigit = false;
      activeRunHasBorder = false;
    } else if (
      local === 'bdr' &&
      activeCellIndex === 0 &&
      (selfClose
        ? exactPath('document', 'body', 'tbl', 'tr', 'tc', 'p', 'r', 'rPr')
        : exactPath('document', 'body', 'tbl', 'tr', 'tc', 'p', 'r', 'rPr', 'bdr'))
    ) {
      const bdrVal = getAttr(attrs, 'val');
      if (bdrVal && bdrVal !== 'nil' && bdrVal !== 'none') activeRunHasBorder = true;
    } else if (local === 't' && !selfClose) {
      inWt = true;
      wtBuffer = '';
    } else if (activeRow !== null && stack.length >= 6 && stack[4] === 'tc') {
      if (local === 'sym') {
        const font = getAttr(attrs, 'font');
        const char = getAttr(attrs, 'char');
        activeCellSegments.push(font === 'CommercialPi BT' && char === 'F045' ? '\u2300' : `[Symbol ${font} ${char}]`);
      } else if (local === 'drawing' || local === 'pict') {
        activeCellSegments.push('[Image]');
      } else if (local === 'tab' || local === 'br') {
        activeCellSegments.push(' ');
      }
    }
  }

  return { tables, paragraphs: bodyParagraphs };
}

export function readDocxWordData(docxBuffer: Buffer): RawWordDocumentData {
  const entries = listZipEntries(docxBuffer);
  const customEntries = entries
    .filter((entry) => /^customXml\/[^/]+\.xml$/.test(entry.name) && entry.uncompressedSize <= MAX_CUSTOM_XML_BYTES)
    .slice(0, MAX_CUSTOM_XML_ENTRIES);

  let standardMetadata: WordStandardMetadata | null = null;
  for (const entry of customEntries) {
    try {
      const xml = readZipEntryBuffer(docxBuffer, entry, MAX_CUSTOM_XML_BYTES).toString('utf8');
      const parsed = parseStandardMetadata(xml);
      if (parsed) {
        standardMetadata = parsed;
        break;
      }
    } catch {
      standardMetadata = null;
    }
  }

  const docEntry = entries.find((entry) => entry.name === 'word/document.xml');
  if (!docEntry) throw new Error('Invalid Word document body.');
  const documentXml = readZipEntryBuffer(docxBuffer, docEntry, MAX_XML_DOC_BYTES).toString('utf8');
  const { tables, paragraphs } = parseDocumentXml(documentXml);
  return { tables, paragraphs, standardMetadata };
}
