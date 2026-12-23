import { readFile } from "fs/promises";
import { fileURLToPath } from "url";

interface ElectronClipboard {
  readImage(): { isEmpty(): boolean; toPNG(): Uint8Array<ArrayBuffer> };
  readBuffer(format: string): Buffer;
  read(format: string): string;
}

const IMAGE_FILE = /\.(png|jpe?g|webp|bmp|gif|avif)$/i;

/** Path of a file copied in Explorer or Finder, if there is one. */
function copiedFilePath(clipboard: ElectronClipboard): string | null {
  if (process.platform === "win32") {
    return clipboard.readBuffer("FileNameW").toString("utf16le").split("\0")[0] || null;
  }
  if (process.platform === "darwin") {
    const url = clipboard.read("public.file-url");
    return url ? fileURLToPath(url) : null;
  }
  return null;
}

/** The image on the clipboard: a screenshot, a copied picture or a copied image file. */
export async function readClipboardImage(): Promise<Blob | null> {
  const { clipboard } = require("electron") as { clipboard: ElectronClipboard };

  // Checked first because macOS offers a copied file's icon as an image.
  const path = copiedFilePath(clipboard);
  if (path && IMAGE_FILE.test(path)) {
    return new Blob([await readFile(path)]);
  }

  const image = clipboard.readImage();
  return image.isEmpty() ? null : new Blob([image.toPNG()], { type: "image/png" });
}
