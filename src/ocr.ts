import { createWorker, OEM, PSM, type Worker as OcrWorker } from "tesseract.js";
import workerSource from "embedded:worker";
import coreSource from "embedded:core";
import engData from "embedded:eng";

/** Tesseract reads small screen text far better when it is enlarged. */
const UPSCALE = 3;
const MAX_PIXELS = 24_000_000;

async function startWorker(): Promise<OcrWorker> {
  const script = { type: "text/javascript" };
  const urls = [
    URL.createObjectURL(new Blob([workerSource], script)),
    URL.createObjectURL(new Blob([coreSource], script)),
    URL.createObjectURL(new Blob([engData])),
  ];
  try {
    // tesseract.js checks that corePath ends in "js" and appends a file name to
    // langPath. Blob URLs ignore the "#" part, so it absorbs both.
    const worker = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: urls[0],
      corePath: `${urls[1]}#core.js`,
      langPath: `${urls[2]}#`,
      cacheMethod: "none",
      // Failures already reject the pending call; without a handler
      // tesseract.js would throw them a second time as uncaught errors.
      errorHandler: () => {},
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    return worker;
  } finally {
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
