import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.webp': 'image/webp',
};

export async function serveStaticFromDir(dirName: string, rawFilename: string): Promise<NextResponse> {
  try {
    const safeName = path.basename(decodeURIComponent(rawFilename));
    const baseDir = path.join(process.cwd(), dirName);
    const fullPath = path.join(baseDir, safeName);

    if (!fullPath.startsWith(baseDir) || !fs.existsSync(fullPath)) {
      return NextResponse.json({ error: '檔案不存在' }, { status: 404 });
    }

    const buffer = fs.readFileSync(fullPath);
    const ext = path.extname(safeName).toLowerCase();
    const contentType = MIME_MAP[ext] || 'application/octet-stream';

    return new NextResponse(buffer, {
      status: 200,
      headers: { 'Content-Type': contentType },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '讀取檔案失敗';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
