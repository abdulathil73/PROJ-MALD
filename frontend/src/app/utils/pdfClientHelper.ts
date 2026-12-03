import * as pdfjsLib from "pdfjs-dist";
import { setupPdfWorker } from "./appUtils";

const MAX_SCAN_PAGES = 10;

/**
 * Inspect an uploaded PDF in the browser:
 * - Checks if the PDF contains selectable text.
 * - If text density is low (scanned PDF), renders up to 10 pages as PNG data URIs
 *   so the backend Tesseract OCR + Gemini Vision pipeline can extract text accurately.
 */
export async function preparePdfPageImagesIfScanned(file: File): Promise<{
  pageCount: number;
  pageImages: string[];
}> {
  const lib = (window as any).pdfjsLib || pdfjsLib;
  if (!lib || !lib.getDocument) {
    return { pageCount: 1, pageImages: [] };
  }

  try {
    setupPdfWorker(lib);
  } catch {
    // Fallback handled below
  }

  const buf = await file.arrayBuffer();
  let pdfDoc: any;
  try {
    pdfDoc = await lib.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise;
  } catch {
    if (lib.GlobalWorkerOptions) lib.GlobalWorkerOptions.workerSrc = "";
    pdfDoc = await lib.getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise;
  }

  const pageCount = pdfDoc.numPages || 1;
  let totalChars = 0;

  try {
    const checkPages = Math.min(pageCount, 3);
    for (let i = 1; i <= checkPages; i++) {
      const page = await pdfDoc.getPage(i);
      const content = await page.getTextContent();
      for (const item of content.items as any[]) {
        if (typeof item?.str === "string") {
          totalChars += item.str.replace(/[^A-Za-z0-9]/g, "").length;
        }
      }
    }

    const avgChars = totalChars / Math.max(1, checkPages);
    if (avgChars >= 35) {
      return { pageCount, pageImages: [] };
    }

    const pageImages: string[] = [];
    const pagesToRender = Math.min(pageCount, MAX_SCAN_PAGES);
    for (let i = 1; i <= pagesToRender; i++) {
      const page = await pdfDoc.getPage(i);
      const viewport = page.getViewport({ scale: 1.8 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      await page.render({ canvasContext: ctx, viewport }).promise;
      pageImages.push(canvas.toDataURL("image/png"));
    }

    return { pageCount, pageImages };
  } finally {
    await pdfDoc.destroy?.().catch(() => {});
  }
}
