import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./cloudflare/native-backend/wrangler.jsonc",
      },
      miniflare: {
        compatibilityDate: "2026-12-06",
      },
    }),
  ],
  test: {
    include: ["cloudflare/native-backend/quote-hub.runtime-test.mjs"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
    fileParallelism: false,
  },
});
