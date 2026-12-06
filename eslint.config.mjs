import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", ".vinext/**", ".cloudflare/**", "dist/**", "out/**", "build/**", "next-env.d.ts", "public/vendor/**", "test-results/**", "playwright-report/**"])
]);

export default eslintConfig;
