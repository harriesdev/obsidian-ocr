import { Editor, MarkdownFileInfo, MarkdownView, Menu, MenuItem, Notice, Plugin } from "obsidian";
import { readClipboardImage } from "./clipboard";
import { Ocr } from "./ocr";

const TITLE = "Paste Image OCR";

/**
 * Move our item to directly below "Paste as plain text"; Obsidian would put it
 * after "Select all". This uses undocumented menu fields, so if they ever
 * change the item just stays where Obsidian put it.
 */
function placeBelowPaste(menu: Menu, item: MenuItem): void {
  const { items } = menu as unknown as { items?: { iconEl?: HTMLElement }[] };
  if (!Array.isArray(items)) return;
  const own = items.indexOf(item as object);
  // Matched by icon because the title is translated.
  const paste = items.findIndex((i) => i.iconEl?.querySelector(".lucide-clipboard-type"));
  if (own === -1 || paste === -1 || own < paste) return;
  items.splice(own, 1);
  items.splice(paste + 1, 0, item as object);
}

export default class PasteImageOcrPlugin extends Plugin {
  private ocr = new Ocr();

  onload(): void {
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, info) => {
        menu.addItem((item) => {
          item
            .setSection("clipboard")
            .setTitle(TITLE)
            .setIcon("scan-text")
            .onClick(() => this.pasteText(editor, info));
        });
        const { items } = menu as unknown as { items?: MenuItem[] };
        const added = items?.[items.length - 1];
        if (added) placeBelowPaste(menu, added);
      }),
    );

    // Also a command, so that it can be given a hotkey.
    this.addCommand({
      id: "paste",
      name: "Paste text from clipboard image",
      editorCallback: (editor, info) => this.pasteText(editor, info),
    });
  }

  onunload(): void {
    this.ocr.dispose();
  }

  private async pasteText(editor: Editor, info: MarkdownView | MarkdownFileInfo): Promise<void> {
    const file = info.file;
    let progress: Notice | undefined;
    try {
      const image = await readClipboardImage();
      if (!image) {
        new Notice("There is no image on the clipboard.");
        return;
      }
      progress = new Notice("Reading text from image…", 0);
      const text = await this.ocr.recognize(image);
      if (!text) {
        new Notice("No text was found in the image.");
      } else if (info.file !== file) {
        // The pane now shows another note: don't paste into the wrong one.
        await navigator.clipboard.writeText(text);
        new Notice("You switched notes, so the image text was copied to the clipboard instead.");
      } else {
        editor.replaceSelection(text);
        editor.focus();
      }
    } catch (error) {
      console.error(`${TITLE}:`, error);
      new Notice("Could not read text from the image. See the developer console for details.");
    } finally {
      progress?.hide();
    }
  }
}
