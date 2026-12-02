import type { NextConfig } from 'next';

// The browser uses a relative API in Compose/Kubernetes/Codespaces.
// Allow only configured HTTP(S) origins for the explicit external services.
function configuredOrigin(value: string): string {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Invalid public service origin for CSP');
  }
  return url.origin;
}

const authOrigin = configuredOrigin(
  process.env.NEXT_PUBLIC_KEYCLOAK_URL ?? 'http://localhost:8081',
);
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';
const apiOrigin = apiUrl.startsWith('/') && !apiUrl.startsWith('//')
  ? ''
  : configuredOrigin(apiUrl);
const apiSources = apiOrigin ? ` ${apiOrigin}` : '';
const csp = [
  "default-src 'self'",
  // Next.js inline bootstrap and existing React inline styles are retained
  // until a compatible nonce/hash design is validated in real browsers.
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `connect-src 'self' ${authOrigin}${apiSources}`,
  `frame-src 'self' ${authOrigin}`,
  `img-src 'self' data: blob:${apiSources}`,
  "font-src 'self' data:",
  "media-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const securityHeaders = [
  ...(process.env.NODE_ENV === 'production'
    ? [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=31536000; includeSubDomains',
        },
      ]
    : []),
  {
    key: 'X-DNS-Prefetch-Control',
    value: 'off',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-Frame-Options',
    value: 'SAMEORIGIN',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
  {
    key: 'Content-Security-Policy',
    value: csp,
  },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  async rewrites() {
    const apiInternalUrl = process.env.API_INTERNAL_URL;

    if (!apiInternalUrl) {
      return [];
    }

    return [
      {
        source: '/api/:path*',
        destination: `${apiInternalUrl.replace(/\/$/, '')}/api/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
