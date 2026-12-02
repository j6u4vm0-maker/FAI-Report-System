import { NextResponse } from 'next/server';
import { serveStaticFromDir } from '@/lib/staticFile';

export async function GET(
  _req: Request,
  context: { params: Promise<{ filename: string }> }
): Promise<NextResponse> {
  const { filename } = await context.params;
  return serveStaticFromDir('assets', filename);
}
