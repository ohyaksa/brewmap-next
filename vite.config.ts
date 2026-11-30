import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "./",
  plugins: [react()],
  publicDir: false,
  test: { environment: "node", include: ["src/**/*.test.ts"] }
});