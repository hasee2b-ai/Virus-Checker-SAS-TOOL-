import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1'],
  devIndicators: false,
  // The parent folder also has a lockfile; pin the bundler root to this app.
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
