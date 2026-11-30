import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "/brewmap-next/",
  plugins: [react()],
  // Keep browser imports on the application Firebase SDK, not the isolated test package copy.
  resolve: { dedupe: ["firebase", "@firebase/app", "@firebase/auth", "@firebase/firestore"] },
  // BrewMotion ES modules are copied as public assets; relative imports stay intact.
  publicDir: "public/brewmotion",
  test: { environment: "node", include: ["src/**/*.test.ts", "src/**/*.test.tsx"] }
});