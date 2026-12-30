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
 * Builds a complete, standalone HTML5 print document that anchors `.print-area`
 * strictly to the top-left of either an A5 or A4 portrait sheet.
 */
export function buildStandaloneInvoicePrintDocument(
  options: StandaloneInvoicePrintOptions
): string {
  const isA4 = options.paperSize === "a4";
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
    <style>
      @page {
        size: ${isA4 ? "A4 portrait" : "A5 portrait"};
        margin: ${isA4 ? "6mm 8mm 8mm 8mm" : "4mm 5mm 5mm 5mm"};
      }
      *, *::before, *::after {
        box-sizing: border-box;
      }
      html, body {
        width: 100% !important;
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
        max-width: none !important;
        margin: 0 !important;
        padding: ${isA4 ? "0 1mm" : "0 0.5mm"} !important;
        background: #ffffff !important;
        color: #000000 !important;
        box-shadow: none !important;
        border: none !important;
        font-size: ${isA4 ? "11px" : "8.5px"} !important;
        line-height: ${isA4 ? "1.38" : "1.28"} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .print-area > :first-child {
        margin-top: 0 !important;
        padding-top: 0 !important;
      }
      .print-area h1 {
        font-size: ${isA4 ? "16px" : "13px"} !important;
      }
      .print-area img.company-print-logo {
        max-height: ${isA4 ? "46px" : "34px"} !important;
        margin-top: 0 !important;
      }
      .print-area .invoice-seal-paid {
        width: ${isA4 ? "72px" : "58px"} !important;
        height: ${isA4 ? "72px" : "58px"} !important;
        max-height: ${isA4 ? "72px" : "58px"} !important;
      }
      .print-area .invoice-seal-delivered {
        width: ${isA4 ? "132px" : "112px"} !important;
        height: ${isA4 ? "58px" : "50px"} !important;
        max-height: ${isA4 ? "58px" : "50px"} !important;
      }
      .print-area table,
      .print-area thead,
      .print-area thead tr,
      .print-area tbody,
      .print-area tbody tr,
      .print-area td {
        font-size: ${isA4 ? "9.5px" : "7.5px"} !important;
        line-height: ${isA4 ? "1.3" : "1.22"} !important;
      }
      .print-area th {
        font-size: ${isA4 ? "9px" : "7px"} !important;
        line-height: 1.2 !important;
        padding: ${isA4 ? "4px 5px" : "2.5px 2px"} !important;
      }
      .print-area td {
        padding: ${isA4 ? "3.5px 5px" : "2px 2px"} !important;
      }
      .print-area .invoice-product-col {
        width: ${isA4 ? "38%" : "36%"} !important;
        padding-left: ${isA4 ? "6px" : "3px"} !important;
        padding-right: ${isA4 ? "6px" : "3px"} !important;
      }
      .print-area .invoice-bottom-row {
        display: flex !important;
        flex-direction: row !important;
        align-items: flex-start !important;
        justify-content: space-between !important;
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
      }
    </style>
  </head>
  <body>
    ${options.contentHtml}
  </body>
</html>`;
}

/**
 * Clones a `.print-area` DOM node into a clean hidden iframe, waits for images
 * (logo / PAID stamp) to load, and prints strictly from the top of the sheet.
 * Falls back to `window.print()` only if the browser blocks iframe creation.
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

  try {
    const clone = printAreaEl.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".no-print").forEach((el) => el.remove());

    // Normalize every image src to an absolute URL so logo & Paid stamp load inside srcdoc/about:blank
    clone.querySelectorAll("img").forEach((img) => {
      const rawSrc = img.getAttribute("src");
      if (rawSrc && !rawSrc.startsWith("data:") && !rawSrc.startsWith("blob:")) {
        try {
          img.setAttribute("src", new URL(rawSrc, window.location.href).href);
        } catch {}
      }
    });

    const stylesheetHrefs: string[] = [];
    document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      const href = link.getAttribute("href");
      if (!href) return;
      try {
        stylesheetHrefs.push(new URL(href, window.location.href).href);
      } catch {
        stylesheetHrefs.push(href);
      }
    });

    const uppercaseMode =
      document.documentElement.getAttribute("data-uppercase-mode") === "true";

    const docHtml = buildStandaloneInvoicePrintDocument({
      contentHtml: clone.outerHTML,
      title: options.title,
      paperSize: options.paperSize,
      stylesheetHrefs,
      uppercaseMode,
    });

    // Clean up any leftover print iframe from an earlier print call
    document
      .querySelectorAll('iframe[data-invoice-print-frame="true"]')
      .forEach((f) => f.remove());

    const iframe = document.createElement("iframe");
    iframe.setAttribute("data-invoice-print-frame", "true");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin) {
      iframe.remove();
      window.print();
      return;
    }

    frameDoc.open();
    frameDoc.write(docHtml);
    frameDoc.close();

    let printed = false;
    const cleanup = () => {
      document.title = prevTitle;
      setTimeout(() => {
        try {
          iframe.remove();
        } catch {}
      }, 1000);
    };

    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      try {
        frameWin.addEventListener("afterprint", cleanup, { once: true });
      } catch {}
      try {
        frameWin.focus();
        frameWin.print();
      } catch {
        iframe.remove();
        window.print();
      }
      // Fallback cleanup in case afterprint doesn't fire on some browsers
      setTimeout(() => {
        try {
          if (iframe.parentNode) iframe.remove();
        } catch {}
        document.title = prevTitle;
      }, 60_000);
    };

    // Wait for stylesheets + images inside iframe (with a safety timeout so print never hangs)
    let startedWait = false;
    const waitAndPrint = () => {
      if (startedWait) return;
      startedWait = true;
      const imgs = Array.from(frameDoc.querySelectorAll("img"));
      const pendingImgs = imgs.filter((im) => !im.complete);
      const links = Array.from(frameDoc.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[];
      const pendingLinks = links.filter((lk) => !lk.sheet);

      if (pendingImgs.length === 0 && pendingLinks.length === 0) {
        setTimeout(triggerPrint, 80);
        return;
      }

      let remaining = pendingImgs.length + pendingLinks.length;
      const onDone = () => {
        remaining -= 1;
        if (remaining <= 0) setTimeout(triggerPrint, 60);
      };
      pendingImgs.forEach((im) => {
        im.addEventListener("load", onDone, { once: true });
        im.addEventListener("error", onDone, { once: true });
      });
      pendingLinks.forEach((lk) => {
        lk.addEventListener("load", onDone, { once: true });
        lk.addEventListener("error", onDone, { once: true });
      });
      setTimeout(triggerPrint, 1600);
    };

    frameWin.addEventListener("load", waitAndPrint, { once: true });
    if (frameDoc.readyState === "complete") {
      setTimeout(waitAndPrint, 60);
    } else {
      setTimeout(waitAndPrint, 900);
    }
  } catch {
    window.print();
  }
}
