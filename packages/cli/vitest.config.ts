import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@mattkrins/edval-canvas-contracts": resolve(__dirname, "../contracts/src/index.ts"),
      "@mattkrins/edval-canvas-sync": resolve(__dirname, "../sync/src/index.ts"),
      "@mattkrins/edval-canvas-utils": resolve(__dirname, "../utils/src/index.ts"),
    },
  },
  test: {
    environment: "node",
  },
});
