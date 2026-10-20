import type { NextConfig } from "next";

// The Python backend (FastAPI on :8000) stays the single source of truth.
// This app only proxies to it on localhost, so everything still runs offline.
const BACKEND = process.env.FIELDVOICE_API ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND}/api/:path*` },
      { source: "/data/demo_audio/:path*", destination: `${BACKEND}/data/demo_audio/:path*` },
      { source: "/i/:code", destination: `${BACKEND}/i/:code` }, // 3-step picture page linked in answer SMS
    ];
  },
  devIndicators: false, // keep the Next.js badge out of the demo video
  experimental: { proxyTimeout: 120_000 }, // speech recognition on CPU can take 5-20 s
};

export default nextConfig;
