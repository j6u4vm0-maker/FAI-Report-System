import { NextResponse } from 'next/server';
import { ensureSeparatedDatabase, readDrawingDatabase } from '@/lib/dbService';
import { buildFaiStandardDocx } from '@/lib/exportFaiStandardDocx';
import { prisma } from '@/lib/prisma';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (typeof body?.partId !== 'string' || !body.partId || body.partId.length > 200
        || typeof body.revisionId !== 'string' || !body.revisionId || body.revisionId.length > 200) {
      return NextResponse.json({ error: '請先選擇品名及圖面版次。' }, { status: 400 });
    }
    await ensureSeparatedDatabase();
    const db = await prisma.$transaction((tx) => readDrawingDatabase(tx, false));
    const part = db.parts.find((entry) => entry.id === body.partId);
    const revision = part?.revisions.find((entry) => entry.id === body.revisionId);
    if (!part || !revision) return NextResponse.json({ error: '找不到此品名或圖面版次，請重新整理。' }, { status: 404 });
    const incomplete = revision.items.find((item) => !item.spec.trim() || !item.tool.trim());
    if (incomplete) return NextResponse.json({ error: `第 ${incomplete.no} 項缺少規格或量具，請補齊後再匯出。` }, { status: 400 });
    const preset = db.settings.generalTolerancePresets.find((entry) => entry.id === revision.generalTolPresetId)
      ?? db.settings.generalTolerancePresets[0] ?? null;
    const document = buildFaiStandardDocx(part, revision, preset, db.settings.tools);
    const fileName = `FAI圖面檢驗標準_${part.partName}_${revision.revCode}.docx`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
    return new NextResponse(new Uint8Array(document), { headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Cache-Control': 'no-store',
    } });
  } catch (error) {
    console.error('FAI standard Word export:', error);
    return NextResponse.json({ error: '圖面檢驗標準 Word 匯出失敗，請稍後重試。' }, { status: 500 });
  }
}
