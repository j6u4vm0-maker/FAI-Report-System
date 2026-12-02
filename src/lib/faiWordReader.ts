import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { NextResponse } from 'next/server';
import { StandardInputError } from '@/lib/dbService';
import { readDocxWordData } from '@/lib/docxXmlReader';
import { isPpapWordLabel, parseWordFai, WORD_STANDARD_IMPORT } from '@/lib/faiWordImport';
import { readWordSampleCount } from '@/lib/wordSampleCount';

const run = promisify(execFile);
let convertingLegacy = false;

export async function readBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new StandardInputError('請提供 Word 檔案或確認資料。');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new StandardInputError('匯入檔案或確認資料過大。Word 檔案上限為 8 MB。');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function previewFaiWord(request: Request, mode: 'standard' | 'sample-count') {
  const fileName = new URL(request.url).searchParams.get('fileName') ?? '';
  const extension = path.extname(fileName).toLowerCase();
  const legacy = extension === '.doc';
  if (!fileName || fileName.length > 260 || !/^[^/\\\x00-\x1f]+$/.test(fileName) || (!legacy && extension !== '.docx')) {
    return NextResponse.json({ error: '請選擇有效的 .doc 或 .docx Word 檔案。' }, { status: 400 });
  }
  if (isPpapWordLabel(fileName)) {
    return NextResponse.json({ error: '偵測到 PPAP 報告。此入口僅支援 FAI Word。' }, { status: 422 });
  }
  if (legacy && convertingLegacy) return NextResponse.json({ error: '已有舊版 Word 正在轉換，請稍後再試。' }, { status: 429 });
  if (legacy) convertingLegacy = true;
  let folder: string | undefined;
  try {
    const data = await readBody(request, 8 * 1024 * 1024);
    const signature = legacy ? 'd0cf11e0a1b11ae1' : '504b0304';
    if (!data.subarray(0, signature.length / 2).equals(Buffer.from(signature, 'hex'))) {
      throw new StandardInputError('檔案內容與 Word 副檔名不符，請在 Word 中另存為 .docx 後再匯入。');
    }
    let tables: Array<{ rows: string[][]; keyRows?: boolean[] }>;
    let paragraphs: string[];
    let standardMetadata: Parameters<typeof parseWordFai>[2];
    if (!legacy) {
      try {
        const direct = readDocxWordData(data);
        tables = direct.tables;
        paragraphs = direct.paragraphs;
        standardMetadata = direct.standardMetadata ?? undefined;
      } catch {
        throw new StandardInputError('無法讀取 .docx，請確認檔案可正常開啟且未加密。');
      }
    } else {
      folder = await mkdtemp(path.join(os.tmpdir(), 'fai-word-'));
      const input = path.join(folder, 'source' + extension);
      await writeFile(input, data);
      let stdout: string;
      try {
        ({ stdout } = await run('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
          path.join(process.cwd(), 'scripts', 'read_fai_word.ps1'), '-InputFile', input,
        ], { encoding: 'utf8', timeout: 45_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }));
      } catch {
        throw new StandardInputError('無法轉換舊版 .doc。請確認 FAI 主機的 Microsoft Word 可使用，或先另存為 .docx 再匯入。');
      }
      ({ tables, paragraphs, standardMetadata } = JSON.parse(stdout));
    }
    if (mode === 'sample-count') {
      if (paragraphs.some(isPpapWordLabel) || tables.some(({ rows }: { rows: string[][] }) =>
        rows.slice(0, 3).some((row) => row.some(isPpapWordLabel)))) {
        throw new StandardInputError('偵測到 PPAP 報告。請選擇 FAI Word。');
      }
      return NextResponse.json(readWordSampleCount(tables, paragraphs));
    }
    const preview = parseWordFai(tables, paragraphs, standardMetadata);
    return NextResponse.json({ ...preview, id: randomUUID(), kind: WORD_STANDARD_IMPORT });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '無法讀取 Word。' }, { status: 422 });
  } finally {
    if (legacy) convertingLegacy = false;
    if (folder) await rm(folder, { recursive: true, force: true }).catch(console.error);
  }
}
