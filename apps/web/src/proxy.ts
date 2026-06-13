import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Route guard proxy — client-side AuthGuard handles JWT from localStorage.
 */
export function proxy(_request: NextRequest) {
  return NextResponse.next();
}

export const config = {
  matcher: ['/appointments/:path*', '/profile/:path*', '/book/:path*', '/admin/:path*'],
};
