import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(
        path.join(process.cwd(), "cloudflare/native-backend/migrations"),
      );
      return {
        wrangler: {
          configPath: "./cloudflare/native-backend/wrangler.test.jsonc",
        },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
          },
        },
      };
    }),
  ],
  test: {
    include: [
      "cloudflare/native-backend/quote-hub.runtime-test.mjs",
      "cloudflare/native-backend/ohlcv-hub.runtime-test.mjs",
      "cloudflare/native-backend/spot-market-hub.runtime-test.mjs",
      "cloudflare/native-backend/ctrader-market-hub.runtime-test.mjs",
    ],
    testTimeout: 15_000,
    hookTimeout: 15_000,
    fileParallelism: false,
  },
});
