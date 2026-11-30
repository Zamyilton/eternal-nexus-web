import path from "node:path";
import type { NextConfig } from "next";

const monorepoRoot = path.join(__dirname, "../..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The shared package ships TypeScript source; Next compiles it.
  transpilePackages: ["@eternal-nexus/shared"],
  outputFileTracingRoot: monorepoRoot,
  // Pixabay audio is streamed by the browser as media requests, not bundled
  // into JS. Cache repeat visits so the 3 MiB theme is not fetched on every
  // reload or gate return. One-day max age allows replacement at the same URL.
  // Firebase sign-in served from our own domain (Firebase's "redirect best
  // practices", option 3): with NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN set to the
  // site's own domain, Google sign-in works on Safari and iOS, which block the
  // cross-site storage a firebaseapp.com handler needs. Harmless until then.
  async rewrites() {
    const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    if (!project) return [];
    return [
      { source: "/__/auth/:path*", destination: `https://${project}.firebaseapp.com/__/auth/:path*` },
      { source: "/__/firebase/:path*", destination: `https://${project}.firebaseapp.com/__/firebase/:path*` },
    ];
  },
  async headers() {
    return [{
      source: "/audio/pixabay/:filename*",
      headers: [{
        key: "Cache-Control",
        value: "public, max-age=86400, stale-while-revalidate=604800",
      }],
    }];
  },
  turbopack: {
    root: monorepoRoot,
  },
};

export default nextConfig;
