import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactCompiler: true,
  // The monorepo root (one lockfile for all workspaces), so Turbopack never guesses from stray lockfiles.
  turbopack: { root: path.join(__dirname, '../..') },
  images: {
    // External avatars load in the browser; avoids server-side fetch SSL failures on some Windows/Node setups.
    unoptimized: true,
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'plus.unsplash.com' },
    ],
  },
};

export default nextConfig;
