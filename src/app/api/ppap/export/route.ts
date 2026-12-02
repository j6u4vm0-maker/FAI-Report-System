import { NextResponse } from 'next/server';
import { buildPpapDocx } from '@/lib/exportPpapDocx';
import type { PpapDocument } from '@/lib/ppap';

export async function POST(request: Request) {
  try {
    const { doc, drawings } = await request.json() as { doc: PpapDocument; drawings: { data: string; width: number; height: number }[] };
    if (!doc?.id || !Array.isArray(doc.items) || !Array.isArray(drawings) || !drawings.length || drawings.length !== doc.drawingPages.length)
      return NextResponse.json({ error: '請先上傳 PPAP 圖面並完成報告。' }, { status: 400 });
    const body = buildPpapDocx(doc, drawings);
    return new NextResponse(new Uint8Array(body), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': 'attachment; filename="PPAP.docx"' } });
  } catch (error) { console.error('PPAP export:', error); return NextResponse.json({ error: 'PPAP Word 產生失敗。' }, { status: 500 }); }
}
