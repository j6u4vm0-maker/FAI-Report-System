import { NextResponse, type NextRequest } from 'next/server';
import { PPAP_ENABLED } from '@/lib/features';

export function middleware(request: NextRequest) {
  if (PPAP_ENABLED) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/ppap')) {
    return NextResponse.json({ error: 'PPAP 功能目前暫停使用。' }, { status: 403 });
  }
  return NextResponse.redirect(new URL('/', request.url));
}

export const config = { matcher: ['/ppap/:path*', '/api/ppap/:path*'] };
