/**
 * Standalone top-anchored print engine for invoices, quotations, delivery notes,
 * GRNs, purchase orders, and transfer slips.
 *
 * Prints from a clean isolated hidden <iframe> containing ONLY the `.print-area`
 * document — zero modal backdrop (`fixed inset-0 flex items-center justify-center`),
 * zero React `#root`, zero `html, body { height: 100% }`, and zero scroll offset —
 * guaranteeing every A5 and A4 printout starts strictly at the top of the sheet.
 */

export interface StandaloneInvoicePrintOptions {
  contentHtml: string;
  title: string;
  paperSize: "a5" | "a4";
  stylesheetHrefs?: string[];
  uppercaseMode?: boolean;
}

function escapeHtmlAttr(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Builds the shared A5/A4 top-anchored print CSS rules used by both the standalone
 * HTML document builder and the synchronous direct-body print portal.
 */
export function buildInvoicePrintCssRules(paperSize: "a5" | "a4"): string {
  const isA4 = paperSize === "a4";
  return `
      @page {
        size: ${isA4 ? "A4 portrait" : "A5 portrait"};
        margin: ${isA4 ? "6mm 8mm 8mm 8mm" : "4mm 6mm 5mm 5mm"};
      }
      *, *::before, *::after {
        box-sizing: border-box;
      }
      html, body {
        width: 100% !important;
        max-width: 100% !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #0f172a !important;
        display: block !important;
        vertical-align: top !important;
        overflow: visible !important;
        overflow-x: visible !important;
        overflow-y: visible !important;
        font-family: 'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .print-area {
        position: static !important;
        top: 0 !important;
        left: 0 !important;
        display: block !important;
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        box-shadow: none !important;
        border: none !important;
        font-size: ${isA4 ? "12px" : "10px"} !important;
        line-height: ${isA4 ? "1.38" : "1.3"} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .print-area > :first-child {
        margin-top: 0 !important;
        padding-top: 0 !important;
      }
      .print-area h1 {
        font-size: ${isA4 ? "19px" : "16.5px"} !important;
        line-height: 1.2 !important;
      }
      .print-area h2 {
        font-size: ${isA4 ? "13.5px" : "11.5px"} !important;
        line-height: 1.25 !important;
      }
      .print-area .invoice-company-sub {
        font-size: ${isA4 ? "11px" : "9.5px"} !important;
      }
      .print-area .invoice-meta-row {
        display: flex !important;
        justify-content: space-between !important;
        align-items: flex-start !important;
        gap: ${isA4 ? "12px" : "8px"} !important;
        width: 100% !important;
      }
      .print-area .invoice-meta-left {
        flex: 1 1 54% !important;
        min-width: 0 !important;
        font-size: ${isA4 ? "11px" : "9.5px"} !important;
      }
      .print-area .invoice-meta-left p,
      .print-area .invoice-meta-left div {
        font-size: ${isA4 ? "11px" : "9.5px"} !important;
      }
      .print-area .invoice-meta-right {
        flex: 0 0 44% !important;
        max-width: 44% !important;
        min-width: 0 !important;
        text-align: right !important;
        font-size: ${isA4 ? "11px" : "9.5px"} !important;
        overflow-wrap: break-word !important;
      }
      .print-area .invoice-meta-right .invoice-doc-badge {
        font-size: ${isA4 ? "11px" : "9.5px"} !important;
      }
      .print-area img.company-print-logo {
        max-height: ${isA4 ? "54px" : "42px"} !important;
        height: ${isA4 ? "54px" : "42px"} !important;
        width: auto !important;
        margin-top: 0 !important;
      }
      .print-area .invoice-seal-paid {
        width: ${isA4 ? "88px" : "74px"} !important;
        height: ${isA4 ? "88px" : "74px"} !important;
        max-height: ${isA4 ? "88px" : "74px"} !important;
        border: none !important;
        outline: none !important;
        box-shadow: none !important;
        transform: none !important;
      }
      .print-area .invoice-seal-delivered {
        width: ${isA4 ? "138px" : "116px"} !important;
        height: ${isA4 ? "60px" : "52px"} !important;
        max-height: ${isA4 ? "60px" : "52px"} !important;
      }
      .print-area table {
        width: 100% !important;
        max-width: 100% !important;
        table-layout: fixed !important;
        border-collapse: collapse !important;
      }
      .print-area table,
      .print-area thead,
      .print-area thead tr,
      .print-area tbody,
      .print-area tbody tr,
      .print-area td {
        font-size: ${isA4 ? "11px" : "9.2px"} !important;
        line-height: ${isA4 ? "1.32" : "1.24"} !important;
      }
      .print-area th {
        font-size: ${isA4 ? "10px" : "7.8px"} !important;
        line-height: 1.15 !important;
        padding: ${isA4 ? "5px 4px" : "3.5px 1px"} !important;
        white-space: nowrap !important;
        vertical-align: bottom !important;
      }
      .print-area td {
        padding: ${isA4 ? "4.5px 4px" : "3px 1.5px"} !important;
        vertical-align: top !important;
      }
      /* Exact 100% fixed column budget for 9-column Sales/Purchase bills (zero right-edge clipping!) */
      .print-area .col-sr { width: 4.5% !important; }
      .print-area .invoice-product-col {
        width: ${isA4 ? "30%" : "27.8%"} !important;
        padding-left: ${isA4 ? "5px" : "2.5px"} !important;
        padding-right: ${isA4 ? "5px" : "2.5px"} !important;
        white-space: normal !important;
        overflow-wrap: break-word !important;
      }
      .print-area .col-gdn { width: ${isA4 ? "6.5%" : "7.8%"} !important; }
      .print-area .col-pack { width: ${isA4 ? "12.5%" : "12.8%"} !important; }
      .print-area .col-qty { width: ${isA4 ? "6.5%" : "7.8%"} !important; }
      .print-area .col-rate { width: ${isA4 ? "9.5%" : "8.7%"} !important; }
      .print-area .col-gst { width: ${isA4 ? "8%" : "7.4%"} !important; }
      .print-area .col-exp { width: ${isA4 ? "11.5%" : "11.7%"} !important; }
      .print-area .col-total { width: ${isA4 ? "11%" : "11.5%"} !important; }
      /* 6-column Delivery Note layout (exact 100%) */
      .print-area table.invoice-table-dn .col-sr { width: 6% !important; }
      .print-area table.invoice-table-dn .invoice-product-col { width: 44% !important; }
      .print-area table.invoice-table-dn .col-gdn { width: 10% !important; }
      .print-area table.invoice-table-dn .col-pack { width: 16% !important; }
      .print-area table.invoice-table-dn .col-qty { width: 10% !important; }
      .print-area table.invoice-table-dn .col-exp { width: 14% !important; }
      .print-area .invoice-bottom-row {
        display: flex !important;
        flex-direction: row !important;
        align-items: flex-start !important;
        justify-content: space-between !important;
        gap: ${isA4 ? "14px" : "8px"} !important;
        width: 100% !important;
      }
      .print-area .invoice-bank-col {
        flex: 1 1 54% !important;
        min-width: 0 !important;
        font-size: ${isA4 ? "11.5px" : "9.8px"} !important;
      }
      .print-area .invoice-bank-col div {
        font-size: ${isA4 ? "11.5px" : "9.8px"} !important;
      }
      .print-area .invoice-totals-col {
        flex: 0 0 43% !important;
        width: 43% !important;
        max-width: 43% !important;
        min-width: 0 !important;
        font-size: ${isA4 ? "11.5px" : "10px"} !important;
      }
      .print-area .invoice-grand-total-row,
      .print-area .invoice-grand-total-row span {
        font-size: ${isA4 ? "14px" : "12px"} !important;
      }
      .print-area thead {
        display: table-header-group;
      }
      .print-area tr {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .no-print {
        display: none !important;
      }`;
}

/**
 * Builds a complete, standalone HTML5 print document that anchors `.print-area`
 * strictly to the top-left of either an A5 or A4 portrait sheet.
 */
export function buildStandaloneInvoicePrintDocument(
  options: StandaloneInvoicePrintOptions
): string {
  const stylesheets = (options.stylesheetHrefs || [])
    .filter(Boolean)
    .map((href) => `<link rel="stylesheet" href="${escapeHtmlAttr(href)}" />`)
    .join("\n    ");

  const workspaceAttrs = options.uppercaseMode
    ? ' data-workspace="true" data-uppercase-mode="true"'
    : ' data-workspace="true"';

  return `<!DOCTYPE html>
<html lang="en"${workspaceAttrs}>
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtmlText(options.title || "Invoice")}</title>
    ${stylesheets}
    <style>${buildInvoicePrintCssRules(options.paperSize)}
    </style>
  </head>
  <body>
    ${options.contentHtml}
  </body>
</html>`;
}

/**
 * Mounts a clean direct-body print portal (`#rjgoc-direct-print-root`) containing ONLY the
 * cloned `.print-area` and invokes `window.print()` synchronously inside the user click event.
 *
 * Why direct-body synchronous print instead of a hidden 0x0 opacity:0 iframe:
 * - Works reliably on Microsoft Edge, Chrome, Firefox, Safari, iOS Safari, and Android Chrome
 *   (hidden 0x0 iframes + async setTimeout print() are blocked or render blank on Edge/mobile!).
 * - Zero modal backdrop, zero flex centering, zero external stylesheet re-fetching, and guaranteed
 *   top-of-sheet anchoring for both A5 and A4 across single-page and long multi-page bills.
 */
export function printInvoiceElementFromTop(
  printAreaEl: HTMLElement | null,
  options: { title: string; paperSize: "a5" | "a4" }
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const prevTitle = document.title;
  document.title = options.title;

  if (!printAreaEl) {
    window.print();
    return;
  }

  const PORTAL_ID = "rjgoc-direct-print-root";
  const STYLE_ID = "rjgoc-direct-print-style";
  const BODY_CLASS = "rjgoc-direct-printing";

  const removeExisting = () => {
    try {
      document.getElementById(PORTAL_ID)?.remove();
      document.getElementById(STYLE_ID)?.remove();
      document.body.classList.remove(BODY_CLASS);
      document
        .querySelectorAll('iframe[data-invoice-print-frame="true"]')
        .forEach((f) => f.remove());
    } catch {}
  };

  try {
    removeExisting();

    const clone = printAreaEl.cloneNode(true) as HTMLElement;
    const origImgs =
      typeof printAreaEl.querySelectorAll === "function"
        ? Array.from(printAreaEl.querySelectorAll("img"))
        : [];
    const clonedImgs =
      typeof clone.querySelectorAll === "function"
        ? Array.from(clone.querySelectorAll("img"))
        : [];

    // Preserve already-decoded image data on the print clone BEFORE calling window.print().
    // Never reset `src` on an inlined `data:` image (e.g. City Sales Paid seal), and synchronously
    // snapshot already-loaded external images (e.g. company logo) onto an opaque white canvas so
    // Edge/Chrome never print an undecoded placeholder box.
    clonedImgs.forEach((img, idx) => {
      try {
        img.loading = "eager";
        img.decoding = "sync";
      } catch {}
      const rawSrc = img.getAttribute("src") || "";
      if (!rawSrc || rawSrc.startsWith("data:") || rawSrc.startsWith("blob:")) {
        return;
      }
      const origImg = origImgs[idx];
      if (origImg && origImg.complete && origImg.naturalWidth > 0 && origImg.naturalHeight > 0) {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = origImg.naturalWidth;
          canvas.height = origImg.naturalHeight;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(origImg, 0, 0);
            const dataUrl = canvas.toDataURL("image/png");
            if (dataUrl && dataUrl.startsWith("data:image/")) {
              img.setAttribute("src", dataUrl);
              return;
            }
          }
        } catch {}
      }
      try {
        const absUrl = new URL(rawSrc, window.location.href).href;
        if (absUrl !== rawSrc) {
          img.setAttribute("src", absUrl);
        }
      } catch {}
    });

    clone.querySelectorAll(".no-print").forEach((el) => el.remove());

    const portal = document.createElement("div");
    portal.id = PORTAL_ID;
    portal.setAttribute("data-paper-size", options.paperSize);
    portal.appendChild(clone);

    const styleEl = document.createElement("style");
    styleEl.id = STYLE_ID;
    styleEl.textContent = `
      @media screen {
        #${PORTAL_ID} {
          position: fixed !important;
          left: -99999px !important;
          top: 0 !important;
          width: 1px !important;
          height: 1px !important;
          overflow: hidden !important;
          opacity: 0 !important;
          pointer-events: none !important;
        }
      }
      @media print {
        ${buildInvoicePrintCssRules(options.paperSize)}
        body.${BODY_CLASS} > *:not(#${PORTAL_ID}) {
          display: none !important;
        }
        body.${BODY_CLASS} > #${PORTAL_ID} {
          position: static !important;
          top: 0 !important;
          left: 0 !important;
          display: block !important;
          width: 100% !important;
          max-width: 100% !important;
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: visible !important;
          background: #ffffff !important;
        }
      }
    `;

    // Append portal and style at the very end of body so our @page and print rules win the cascade
    // immediately even when switching between A5 and A4 on the same click.
    document.body.appendChild(portal);
    document.body.appendChild(styleEl);
    document.body.classList.add(BODY_CLASS);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.title = prevTitle;
      removeExisting();
    };

    try {
      window.addEventListener("afterprint", cleanup, { once: true });
    } catch {}

    // Fallback cleanup in case a mobile browser does not fire afterprint
    setTimeout(cleanup, 60_000);

    // Invoke synchronously inside the user gesture so Edge, Safari, Chrome, and mobile never block print
    try {
      window.focus();
    } catch {}
    window.print();
  } catch {
    removeExisting();
    document.title = prevTitle;
    window.print();
  }
}
