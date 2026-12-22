import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and reads cookies, so static prerendering and Cache Components are off.
  cacheComponents: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // PDF libraries are loaded from node_modules at runtime instead of being bundled.
  serverExternalPackages: ["pdfjs-dist", "pdf-lib", "@napi-rs/canvas"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
