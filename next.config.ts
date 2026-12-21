import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and reads cookies, so static prerendering and Cache Components are off.
  cacheComponents: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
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
