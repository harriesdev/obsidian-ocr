import esbuild from "esbuild";
import { copyFileSync, readFileSync, statSync } from "node:fs";
import { brotliCompressSync, constants, gunzipSync } from "node:zlib";

// The OCR engine and English data are embedded in main.js so that the plugin
// works offline and installs as just main.js + manifest.json. They are Brotli
// compressed to keep main.js under Obsidian Sync Standard's 5 MB file limit.
const SYNC_LIMIT = 5_000_000;
const embedded = {
  "embedded:worker": () => readFileSync("node_modules/tesseract.js/dist/worker.min.js"),
  "embedded:core": () => readFileSync("node_modules/tesseract.js-core/tesseract-core-simd-lstm.js"),
  "embedded:wasm": () => readFileSync("node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm"),
  "embedded:eng": () => gunzipSync(readFileSync("node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz")),
};
const brotli = (data) =>
  brotliCompressSync(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
    },
  });

await esbuild.build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  minify: true,
  format: "cjs",
  target: "es2021",
  // "browser" makes tesseract.js use its Web Worker implementation.
  platform: "browser",
  external: ["obsidian", "electron", "fs", "url", "zlib"],
  logLevel: "info",
  plugins: [
    {
      name: "embedded",
      setup(build) {
        build.onResolve({ filter: /^embedded:/ }, ({ path }) => ({ path, namespace: "embedded" }));
        // Exported as a base64 string, decoded only when OCR is first used.
        build.onLoad({ filter: /.*/, namespace: "embedded" }, ({ path }) => ({
          contents: brotli(embedded[path]()).toString("base64"),
          loader: "text",
        }));
      },
    },
  ],
});
copyFileSync("manifest.json", "dist/manifest.json");

const size = statSync("dist/main.js").size;
if (size >= SYNC_LIMIT) throw Error(`main.js is ${size} bytes, over Obsidian Sync's 5 MB limit`);
