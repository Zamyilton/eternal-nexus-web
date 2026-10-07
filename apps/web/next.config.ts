import path from "node:path";
import type { NextConfig } from "next";

const monorepoRoot = path.join(__dirname, "../..");

// Models and images keep their names when they change, so they can't be cached
// forever. A day fresh, then served from the phone's cache at once while a
// newer copy is checked in the background: returning players on mobile data
// skip the downloads (and the round trips to ask whether anything changed).
const ASSET_CACHE = "public, max-age=86400, stale-while-revalidate=2592000";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The shared package ships TypeScript source; Next compiles it.
  transpilePackages: ["@eternal-nexus/shared"],
  outputFileTracingRoot: monorepoRoot,
  turbopack: {
    root: monorepoRoot,
  },
  async headers() {
    return [
      { source: "/models/:path*", headers: [{ key: "Cache-Control", value: ASSET_CACHE }] },
      { source: "/images/:path*", headers: [{ key: "Cache-Control", value: ASSET_CACHE }] },
    ];
  },
};

export default nextConfig;
