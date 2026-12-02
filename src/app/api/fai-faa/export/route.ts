import { NextResponse } from 'next/server';
import { buildFaiFaaDocx, safeFaiFaaRows, validateFaiFaaRows } from '@/lib/exportFaiFaaDocx';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const rows = safeFaiFaaRows(body?.rows);
    if (!rows) return NextResponse.json({ error: '表格資料格式有誤。' }, { status: 400 });
    const error = validateFaiFaaRows(rows);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const document = buildFaiFaaDocx(rows);
    return new NextResponse(new Uint8Array(document), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': 'attachment; filename="FAI-FAA-Dimension-Measurement.docx"' } });
  } catch (error) {
    console.error('FAI/FAA export:', error);
    return NextResponse.json({ error: 'Word 匯出失敗。' }, { status: 500 });
  }
}
