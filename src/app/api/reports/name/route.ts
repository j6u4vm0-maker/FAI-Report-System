import { NextResponse } from 'next/server';
import { ensureSeparatedDatabase } from '@/lib/dbService';
import { prisma } from '@/lib/prisma';
import { readReport } from '@/lib/reportStorage';

export async function PATCH(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json() as { id?: string; version?: number; name?: string };
    if (typeof body?.id !== 'string' || !body.id.trim() || typeof body.version !== 'number'
        || !Number.isSafeInteger(body.version) || body.version < 1
        || typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100) {
      return NextResponse.json({ error: '請輸入 1～100 字的報告名稱。' }, { status: 400 });
    }
    await ensureSeparatedDatabase();
    const changed = await prisma.$executeRaw`
      UPDATE FaiReport SET name = ${body.name.trim()}, version = version + 1
      WHERE id = ${body.id} AND version = ${body.version}`;
    if (!changed) return NextResponse.json({ error: '報告已更新或已刪除，請重新確認後再改名。' }, { status: 409 });
    const report = await readReport(body.id);
    if (!report) return NextResponse.json({ error: '報告已刪除。' }, { status: 404 });
    return NextResponse.json(report);
  } catch (error) {
    console.error('Report rename failed:', error);
    return NextResponse.json({ error: '報告改名失敗，請稍後重試。' }, { status: 500 });
  }
}
