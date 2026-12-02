import { inflateRawSync } from 'node:zlib';

export interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

/**
 * 以純 Node.js 解析 ZIP Central Directory，不依賴外部套件。
 */
export function listZipEntries(zipBuffer: Buffer): ZipEntryMeta[] {
  const minEocd = 22;
  const maxScan = Math.min(zipBuffer.length, 65_557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - minEocd; i >= zipBuffer.length - maxScan; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('無效的 DOCX ZIP 封裝格式');

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntryMeta[] = [];
  let cursor = centralOffset;

  for (let i = 0; i < totalEntries && cursor + 46 <= eocdOffset; i++) {
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const flags = zipBuffer.readUInt16LE(cursor + 8);
    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);
    const nameEncoding = (flags & 0x0800) !== 0 ? 'utf8' : 'latin1';
    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString(nameEncoding);
    entries.push({ name, compressionMethod, compressedSize, uncompressedSize, localHeaderOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

export function readZipEntryBuffer(zipBuffer: Buffer, entry: ZipEntryMeta, maxBytes: number): Buffer {
  if (entry.uncompressedSize > maxBytes) {
    throw new Error(`檔案項目 ${entry.name} 超出大小上限`);
  }
  const offset = entry.localHeaderOffset;
  if (offset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error(`無法讀取 DOCX 項目檔頭：${entry.name}`);
  }
  const nameLen = zipBuffer.readUInt16LE(offset + 26);
  const extraLen = zipBuffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zipBuffer.length) {
    throw new Error(`DOCX 項目資料不完整：${entry.name}`);
  }
  const compressed = zipBuffer.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    if (compressed.length > maxBytes) throw new Error(`檔案項目 ${entry.name} 超出大小上限`);
    return Buffer.from(compressed);
  }
  if (entry.compressionMethod === 8) {
    const out = inflateRawSync(compressed, { maxOutputLength: maxBytes });
    if (out.length > maxBytes) throw new Error(`檔案項目 ${entry.name} 超出大小上限`);
    return out;
  }
  throw new Error(`不支援的 ZIP 壓縮格式 (${entry.compressionMethod})`);
}
