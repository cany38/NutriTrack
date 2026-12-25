import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated output of the Android web build:
    "dist-mobile/**",
    // The Capacitor Android project. Its web assets and native bridge are
    // generated copies of bundled code, not sources to lint:
    "android/**",
    // The desktop shell and its generated server bundle are CommonJS build
    // output, not part of the Next app's source:
    "desktop/**",
  ]),
]);

export default eslintConfig;
