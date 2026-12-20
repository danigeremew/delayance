import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Keep the development indicator clear of the assistant's Send button.
  devIndicators: false,
  async headers() {
    return ['/wordcraft/index.html', '/wordcraft/build.json'].map((source) => ({
      source,
      headers: [{ key: 'Cache-Control', value: 'private, no-cache' }],
    }));
  },
  transpilePackages: [
    '@delayance/design-system',
    '@delayance/document-model',
    '@delayance/document-engine',
  ],
};

export default nextConfig;
