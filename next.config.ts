import type { NextConfig } from 'next';
import { buildSecurityHeaders } from './src/lib/security-headers';

const isProduction = process.env.NODE_ENV === 'production';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1'],
  devIndicators: false,
  // The parent folder also has a lockfile; pin the bundler root to this app.
  turbopack: { root: import.meta.dirname },
  headers() {
    return [{ source: '/:path*', headers: buildSecurityHeaders({ isProduction }) }];
  },
};

export default nextConfig;
