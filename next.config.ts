import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and reads cookies, so static prerendering and Cache Components are off.
  cacheComponents: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // PDF libraries are loaded from node_modules at runtime instead of being bundled.
  serverExternalPackages: ["pdfjs-dist", "pdf-lib", "@napi-rs/canvas"],
  // pdfjs imports its worker with a computed path, and @napi-rs/canvas picks its native binary at
  // runtime, so the file tracer misses them. Ship them with every route that reads a PDF.
  outputFileTracingIncludes: Object.fromEntries(
    ["/api/papers/detect", "/api/papers/prepare", "/api/tests/[id]/parse", "/api/tests/[id]/verify", "/api/tests/[id]/image", "/api/tests/[id]/status", "/api/tests/[id]/pdf"].map((route) => [
      route,
      [
        "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
        "./node_modules/.pnpm/pdfjs-dist@*/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
        "./node_modules/.pnpm/@napi-rs+canvas-linux-x64-gnu@*/node_modules/@napi-rs/canvas-linux-x64-gnu/**",
      ],
    ]),
  ),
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
