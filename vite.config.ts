import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "/brewmap-next/",
  plugins: [react()],
  // BrewMotion ES modules are copied as public assets; relative imports stay intact.
  publicDir: "public/brewmotion",
  test: { environment: "node", include: ["src/**/*.test.ts"] }
});