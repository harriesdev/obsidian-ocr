import esbuild from "esbuild";
import { copyFileSync } from "node:fs";
import { resolve } from "node:path";

// The OCR engine and language data are embedded in main.js so that the plugin
// works offline and installs as just main.js + manifest.json.
const embedded = {
  "embedded:worker": ["node_modules/tesseract.js/dist/worker.min.js", "text"],
  "embedded:core": ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "text"],
  "embedded:eng": ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "binary"],
};

await esbuild.build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  minify: true,
  format: "cjs",
  target: "es2021",
  // "browser" makes tesseract.js use its Web Worker implementation.
  platform: "browser",
  external: ["obsidian", "electron", "fs", "url"],
  logLevel: "info",
  plugins: [
    {
      name: "embedded",
      setup(build) {
        build.onResolve({ filter: /^embedded:/ }, ({ path }) => ({
          path: resolve(embedded[path][0]),
          namespace: "embedded",
          pluginData: embedded[path][1],
        }));
        build.onLoad({ filter: /.*/, namespace: "embedded" }, async ({ path, pluginData }) => {
          const { readFile } = await import("node:fs/promises");
          return { contents: await readFile(path), loader: pluginData };
        });
      },
    },
  ],
});
copyFileSync("manifest.json", "dist/manifest.json");
