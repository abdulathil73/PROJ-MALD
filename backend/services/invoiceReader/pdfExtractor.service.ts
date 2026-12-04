import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";

export interface PdfExtractionResult {
  pageCount: number;
  textByPage: string[];
  combinedText: string;
  isScanned: boolean;
}

const MIN_CHARS_PER_PAGE_DIGITAL = 35;

/**
 * Extract layout-preserving text across all pages of a PDF buffer using pdfjs-dist.
 * Automatically flags PDFs with little or no selectable text as scanned for OCR fallback.
 */
export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<PdfExtractionResult> {
  if (!buffer || buffer.length === 0) {
    throw new Error("PDF buffer is empty.");
  }

  let pdfDoc: any;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: any) {
    throw new Error(`Unable to parse PDF document: ${err?.message || "corrupted or encrypted PDF"}`);
  }

  const pageCount: number = pdfDoc.numPages || 0;
  if (pageCount === 0) {
    throw new Error("PDF contains zero pages.");
  }

  const textByPage: string[] = [];

  try {
    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const content = await page.getTextContent();
      const rows = new Map<number, Array<{ x: number; text: string }>>();

      for (const item of content.items as any[]) {
        const str = typeof item?.str === "string" ? item.str.trim() : "";
        if (!str) continue;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : 0;
        const x = Array.isArray(item.transform) ? Number(item.transform[4]) || 0 : 0;

        let targetY: number | undefined;
        for (const existingY of rows.keys()) {
          if (Math.abs(existingY - y) <= 4) {
            targetY = existingY;
            break;
          }
        }
        if (targetY === undefined) {
          targetY = y;
          rows.set(targetY, []);
        }
        rows.get(targetY)!.push({ x, text: str });
      }

      const sortedRows = Array.from(rows.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([, items]) =>
          items
            .sort((a, b) => a.x - b.x)
            .map((i) => i.text)
            .join("   ")
        );

      textByPage.push(sortedRows.join("\n").trim());
    }
  } finally {
    await pdfDoc.destroy?.().catch(() => {});
  }

  const combinedText = textByPage
    .map((t, idx) => (t ? `--- PAGE ${idx + 1} ---\n${t}` : ""))
    .filter(Boolean)
    .join("\n\n")
    .trim();

  const totalMeaningfulChars = combinedText.replace(/[^A-Za-z0-9]/g, "").length;
  const avgCharsPerPage = totalMeaningfulChars / pageCount;
  const isScanned = totalMeaningfulChars < 20 || avgCharsPerPage < MIN_CHARS_PER_PAGE_DIGITAL;

  return {
    pageCount,
    textByPage,
    combinedText,
    isScanned,
  };
}
