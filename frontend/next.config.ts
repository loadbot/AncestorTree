import type { NextConfig } from "next";

// Standalone output required for Electron desktop builds AND Docker production.
// Web deploys (Vercel) leave this undefined = default SSR behavior.
const isStandaloneMode =
  process.env.ELECTRON_BUILD === 'true' ||
  process.env.DOCKER_BUILD === 'true';

function buildConnectSrc(): string {
  const sources = new Set<string>([
    "'self'",
    'https://*.supabase.co',
    'wss://*.supabase.co',
    'https://accounts.google.com',
    'https://oauth2.googleapis.com',
    'https://vitals.vercel-insights.com',
  ]);

  const customSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (customSupabaseUrl) {
    try {
      const parsed = new URL(customSupabaseUrl);
      sources.add(parsed.origin);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      sources.add(`${wsProto}//${parsed.host}`);
    } catch {
      // Ignore malformed env var at build time
    }
  }

  return Array.from(sources).join(' ');
}

const CONTENT_SECURITY_POLICY =
  `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; connect-src ${buildConnectSrc()}; img-src 'self' data: blob: https:; font-src 'self' data: https:; frame-src 'self' https://accounts.google.com/gsi/; worker-src 'self' blob:; media-src 'self' https: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`;

const nextConfig: NextConfig = {
  output: isStandaloneMode ? 'standalone' : undefined,

  // Ensure sql.js WASM binary is included in standalone output file tracing.
  // Without this, Next.js tree-shaking may exclude the .wasm file.
  outputFileTracingIncludes: process.env.ELECTRON_BUILD ? {
    '/api/desktop-db': ['./node_modules/sql.js/dist/sql-wasm.wasm'],
  } : undefined,

  // Explicitly forward NEXT_PUBLIC_DESKTOP_MODE to the client bundle.
  // Turbopack may not auto-inline NEXT_PUBLIC_* env vars from CLI in all cases.
  env: {
    NEXT_PUBLIC_DESKTOP_MODE: process.env.NEXT_PUBLIC_DESKTOP_MODE || '',
  },

  // Emit baseline security headers for Docker / self-hosted deployments too.
  // Intentionally omits upgrade-insecure-requests and HSTS here so localhost
  // HTTP Docker/Desktop sessions keep working without breaking.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
