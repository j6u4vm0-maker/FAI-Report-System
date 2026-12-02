import { NextResponse } from 'next/server';
import { getLanIpAddresses } from '@/lib/lanSync';

export async function GET(): Promise<NextResponse> {
  try {
    const port = process.env.PORT || '3080';
    const urls = getLanIpAddresses(port);
    return NextResponse.json({ urls }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '取得內網 IP 失敗';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
