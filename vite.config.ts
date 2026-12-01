import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import packageJson from "./package.json" with { type: "json" };

const buildDateTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
}).format(new Date());

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const isFirebaseHosting = env.BM_DEPLOY_TARGET === "firebase";

  return {
    // GitHub Pages is hosted under /brewmap-next/; Firebase Hosting serves at /.
    base: isFirebaseHosting ? "/" : "/brewmap-next/",
    plugins: [react()],
    define: {
      __APP_VERSION__: JSON.stringify(packageJson.version),
      __BUILD_DATETIME__: JSON.stringify(buildDateTime)
    },
    resolve: { dedupe: ["firebase", "@firebase/app", "@firebase/auth", "@firebase/firestore"] },
    // BrewMotion ES modules are copied as public assets; relative imports stay intact.
    publicDir: "public/brewmotion",
    test: { environment: "node", include: ["src/**/*.test.ts", "src/**/*.test.tsx"] }
  };
});
