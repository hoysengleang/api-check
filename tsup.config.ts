import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  sourcemap: true,
  dts: false,
  // src/index.ts already starts with `#!/usr/bin/env node`; esbuild preserves
  // that shebang in the bundle, so dist/index.js is directly executable.
});
