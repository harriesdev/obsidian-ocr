import { createWorker, OEM, PSM, type Worker as OcrWorker } from "tesseract.js";
import { brotliDecompressSync } from "zlib";
import workerSource from "embedded:worker";
import coreSource from "embedded:core";
import wasmSource from "embedded:wasm";
import engSource from "embedded:eng";

/** Tesseract reads small screen text far better when it is enlarged. */
const UPSCALE = 3;
const MAX_PIXELS = 24_000_000;
const STARTUP_TIMEOUT = 60_000;

function blobUrl(base64: string, type: string, append = ""): string {
  const parts: BlobPart[] = [brotliDecompressSync(Buffer.from(base64, "base64")), append];
  return URL.createObjectURL(new Blob(parts, { type }));
}

async function startWorker(): Promise<OcrWorker> {
  const wasm = blobUrl(wasmSource, "application/wasm");
  // Hand the engine our .wasm file. Obsidian's workers can use Node, so the
  // engine would otherwise try to read the file from disk next to itself.
  const coreWrapper = `
;(() => {
  const factory = self.TesseractCore;
  const instantiateWasm = (imports, done) => {
    fetch(${JSON.stringify(wasm)})
      .then((response) => response.arrayBuffer())
      .then((bytes) => WebAssembly.instantiate(bytes, imports))
      .then(({ instance, module }) => done(instance, module), (error) => {
        // Reported to the page through the worker's error event.
        setTimeout(() => { throw error; });
      });
    return {};
  };
  self.TesseractCore = (options = {}) => factory({ ...options, instantiateWasm });
})();`;
  const urls = [
    wasm,
    blobUrl(workerSource, "text/javascript"),
    blobUrl(coreSource, "text/javascript", coreWrapper),
    blobUrl(engSource, "application/octet-stream"),
  ];
  // tesseract.js hands errors while loading data to errorHandler and never
  // settles createWorker, so failures and hangs are turned into a rejection here.
  let timer: number | undefined;
  let fail: (reason: Error) => void = () => {};
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
    timer = window.setTimeout(() => reject(Error("The OCR engine did not start.")), STARTUP_TIMEOUT);
  });
  // tesseract.js checks that corePath ends in "js" and appends a file name to
  // langPath. Blob URLs ignore the "#" part, so it absorbs both.
  const starting = createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: urls[1],
    corePath: `${urls[2]}#core.js`,
    langPath: `${urls[3]}#`,
    cacheMethod: "none",
    // Without a handler tesseract.js also throws each failure as an uncaught error.
    errorHandler: (error: unknown) => fail(Error(String(error))),
  });
  try {
    const worker = await Promise.race([starting, failed]);
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    return worker;
  } catch (error) {
    // Stop a worker that starts after we gave up on it.
    starting.then((worker) => worker.terminate(), () => {});
    throw error;
  } finally {
    window.clearTimeout(timer);
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
}

/** Enlarge and convert to dark-on-light greyscale, which Tesseract expects. */
async function prepare(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(UPSCALE, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)),
  );
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = pixels;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    data[i] = data[i + 1] = data[i + 2] = grey;
    total += grey;
  }
  if (total / (data.length / 4) < 128) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i + 1] = data[i + 2] = 255 - data[i];
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

export class Ocr {
  private worker: Promise<OcrWorker> | null = null;

  async recognize(image: Blob): Promise<string> {
    const prepared = await prepare(image);
    // Started on first use and kept, so later pastes skip the start-up time.
    this.worker ??= startWorker();
    try {
      const { data } = await (await this.worker).recognize(prepared);
      return data.text.trim();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  dispose(): void {
    this.worker?.then((worker) => worker.terminate()).catch(() => {});
    this.worker = null;
  }
}
