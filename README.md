# Paste Image OCR

Obsidian desktop plugin. Copy a picture or take a screenshot, right-click in a
note and choose **Paste Image OCR** to insert the text in the image as plain text.

The OCR engine (Tesseract) and its English data are built into `main.js`, so it
works offline and images never leave the computer. They are Brotli compressed
to keep `main.js` under Obsidian Sync Standard's 5 MB file limit; the build
fails if it goes over.

## Install with BRAT

In Obsidian, run **BRAT: Add a beta plugin for testing** and enter
`harriesdev/obsidian-ocr`.

## Build and install from source

    npm install
    npm run build

Copy `dist/main.js` and `dist/manifest.json` to
`<vault>/.obsidian/plugins/paste-image-ocr/`, reload Obsidian, then enable
**Paste Image OCR** under Settings → Community plugins.

A command, "Paste text from clipboard image", is also available for a hotkey.
