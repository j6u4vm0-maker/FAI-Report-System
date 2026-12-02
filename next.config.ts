import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

export default function createNextConfig(phase: string): NextConfig {
  return {
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    images: {
      unoptimized: true,
    },
    async rewrites() {
      return [
        { source: '/drawings/:path*', destination: '/api/drawings/:path*' },
        { source: '/assets/:path*', destination: '/api/assets/:path*' },
      ];
    },
  };
}
