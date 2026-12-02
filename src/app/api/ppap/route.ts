import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { PpapDocument } from '@/lib/ppap';

export const dynamic = 'force-dynamic';
type Row = { id: string; partId: string; version: number; body: string };

async function ensureTable() {
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS PpapDocument (id TEXT PRIMARY KEY, partId TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL)`;
}
function decode(row: Row): PpapDocument { return { ...JSON.parse(row.body), version: row.version }; }

export async function GET(request: Request) {
  try {
    await ensureTable();
    const id = new URL(request.url).searchParams.get('id');
    const rows = id ? await prisma.$queryRaw<Row[]>`SELECT * FROM PpapDocument WHERE id = ${id}`
      : await prisma.$queryRaw<Row[]>`SELECT * FROM PpapDocument ORDER BY rowid DESC`;
    if (id && !rows.length) return NextResponse.json({ error: '找不到 PPAP 報告。' }, { status: 404 });
    return NextResponse.json(id ? decode(rows[0]) : rows.map(decode));
  } catch (error) { console.error('PPAP GET:', error); return NextResponse.json({ error: '無法讀取 PPAP 報告。' }, { status: 500 }); }
}

export async function POST(request: Request) {
  try {
    const doc = await request.json() as PpapDocument;
    if (!doc?.id || !doc.partId || !doc.partName || !Array.isArray(doc.items) || !Array.isArray(doc.drawingPages))
      return NextResponse.json({ error: 'PPAP 報告資料不完整。' }, { status: 400 });
    await ensureTable();
    const part = await prisma.part.findUnique({ where: { id: doc.partId } });
    if (!part) return NextResponse.json({ error: '找不到品名。' }, { status: 404 });
    await prisma.$executeRaw`INSERT INTO PpapDocument (id, partId, version, body) VALUES (${doc.id}, ${doc.partId}, 1, ${JSON.stringify({ ...doc, version: 1 })})`;
    return NextResponse.json({ ...doc, version: 1 }, { status: 201 });
  } catch (error) { console.error('PPAP POST:', error); return NextResponse.json({ error: '無法新增 PPAP 報告。' }, { status: 500 }); }
}

export async function PATCH(request: Request) {
  try {
    const doc = await request.json() as PpapDocument;
    if (!doc?.id || !Number.isSafeInteger(doc.version) || !Array.isArray(doc.items) || !Array.isArray(doc.drawingPages)
      || doc.items.some((item, index) => item.no !== index + 1 || item.samples.length !== 5))
      return NextResponse.json({ error: 'PPAP 報告資料格式錯誤。' }, { status: 400 });
    await ensureTable();
    const updated = await prisma.$executeRaw`UPDATE PpapDocument SET body = ${JSON.stringify({ ...doc, version: doc.version + 1 })}, version = version + 1 WHERE id = ${doc.id} AND version = ${doc.version}`;
    if (!updated) return NextResponse.json({ error: '報告已在另一頁更新，請重新載入。' }, { status: 409 });
    return NextResponse.json({ ...doc, version: doc.version + 1 });
  } catch (error) { console.error('PPAP PATCH:', error); return NextResponse.json({ error: '無法儲存 PPAP 報告。' }, { status: 500 }); }
}
