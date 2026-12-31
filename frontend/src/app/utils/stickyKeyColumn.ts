// Keeps each table's main identifying column pinned on the left while the table scrolls sideways
// (desktop and mobile). Works app-wide without touching each table: it picks the key column from
// the header row, marks that column's cells as sticky and gives them a solid background so rows
// don't show through. Pick a column yourself with  <th data-sticky-key>, or opt a table out with
// <table data-no-sticky-product>.
//
// Key column, first match wins:
//   1. a unique number / reference: "Invoice #", "Bill / Ref #", "Voucher #", "Batch Number", "Emp ID"…
//   2. the product / item: "Product", "Item Description", "Product Item & Category"…
//   3. the party / name: "Customer Account", "Supplier Account", "Employee Name", "Ledger Name"…
//   4. otherwise the first real column.
// Row counters ("Line #", "SI No", "#"), empty headers and "Action" columns are never picked.

const SERIAL_RE = /^((line|si|sl|s|sr|serial|row)\.?\s*)?(#|no\.?|number)?$/i;
const SKIP_RE = /^actions?$|^select$/i;
const ID_RE = /#|\b(no|number|id|code)\b\.?/i;
const NOT_ID_RE = /phone|mobile|contact|gst|tin\b|vat|tax|qty|quantity|count|days?\b/i;
const PRODUCT_RE = /^(products?|items?)\b/i;
const NAME_RE = /\b(name|account|customer|supplier|vendor|party|partner|ledger|employee|godown|warehouse)\b/i;
const CELL_CLASS = "rj-sticky-col";
const HEAD_CLASS = "rj-sticky-col-head";

const STYLE = `
.${CELL_CLASS}{position:sticky;left:0;z-index:5;}
.${HEAD_CLASS}{z-index:6;}
.${CELL_CLASS}:focus-within{z-index:30;}
[data-rj-scrolled-x] .${CELL_CLASS}{box-shadow:6px 0 8px -6px rgba(0,0,0,.28);}
@media print{.${CELL_CLASS}{position:static;box-shadow:none!important;}}
`;

function headerText(cell: Element): string {
  return (cell.textContent || "").replace(/\s+/g, " ").trim();
}

/** Visual column index → cell, honouring colSpan. Returns null when the column is covered by a spanning cell. */
function cellAtColumn(row: HTMLTableRowElement, col: number): HTMLTableCellElement | null {
  let pos = 0;
  for (const cell of Array.from(row.cells)) {
    const span = cell.colSpan || 1;
    if (col >= pos && col < pos + span) return span === 1 ? cell : null;
    pos += span;
  }
  return null;
}

function findKeyColumn(headRow: HTMLTableRowElement): number {
  const cols: { pos: number; text: string; explicit: boolean }[] = [];
  let pos = 0;
  for (const cell of Array.from(headRow.cells)) {
    const text = headerText(cell);
    if (!SERIAL_RE.test(text) && !SKIP_RE.test(text) && (cell.colSpan || 1) === 1) {
      cols.push({ pos, text, explicit: cell.hasAttribute("data-sticky-key") });
    }
    pos += cell.colSpan || 1;
  }
  const pick =
    cols.find(c => c.explicit) ||
    cols.find(c => ID_RE.test(c.text) && !NOT_ID_RE.test(c.text)) ||
    cols.find(c => PRODUCT_RE.test(c.text)) ||
    cols.find(c => NAME_RE.test(c.text)) ||
    cols[0];
  return pick ? pick.pos : -1;
}

/** Alpha of a computed colour: handles rgb()/rgba() and modern "oklab(… / 0.1)" style values. */
function colourAlpha(c: string | undefined | null): number {
  if (!c || c === "transparent") return 0;
  const slash = c.match(/\/\s*([\d.]+)(%?)\s*\)\s*$/);
  if (slash) return slash[2] ? parseFloat(slash[1]) / 100 : parseFloat(slash[1]);
  const rgba = c.match(/^rgba\([^)]*,\s*([\d.]+)\s*\)$/);
  if (rgba) return parseFloat(rgba[1]);
  return 1;
}

/** Solid background for a sticky cell: the cell's own colour stacked on every see-through ancestor colour. */
function solidBackground(cell: HTMLElement): string {
  const layers: string[] = [];
  let el: HTMLElement | null = cell.parentElement;
  const own = cell.dataset.rjOwnBg;
  if (own && colourAlpha(own) > 0) layers.push(own);
  while (el) {
    const bg = getComputedStyle(el).backgroundColor;
    const alpha = colourAlpha(bg);
    if (alpha > 0) {
      if (alpha >= 0.999) return layers.map(c => `linear-gradient(${c},${c})`).concat(bg).join(",");
      layers.push(bg);
    }
    el = el.parentElement;
  }
  return layers.map(c => `linear-gradient(${c},${c})`).concat("var(--card, #fff)").join(",");
}

const pinnedScrollContainers = new WeakSet<HTMLElement>();

function registerScrollContainer(table: HTMLTableElement) {
  let el = table.parentElement;
  while (el && el !== document.body) {
    const cls = el.className;
    if (typeof cls === "string" && (cls.includes("overflow-x-auto") || cls.includes("overflow-auto"))) {
      pinnedScrollContainers.add(el);
      return;
    }
    el = el.parentElement;
  }
  if (table.parentElement) pinnedScrollContainers.add(table.parentElement);
}

function processTable(table: HTMLTableElement, htmlClass: string) {
  if (table.hasAttribute("data-no-sticky-product")) return;
  const headRow =
    (table.tHead && table.tHead.rows[table.tHead.rows.length - 1]) ||
    (table.rows[0] && Array.from(table.rows[0].cells).every(c => c.tagName === "TH") ? table.rows[0] : null);
  if (!headRow) return;
  const col = findKeyColumn(headRow);
  if (col < 0) return;

  registerScrollContainer(table);

  // Batch reads & cache resolved background per (row.className, cell.className) to avoid O(N * depth) getComputedStyle layout thrash
  const bgCache = new Map<string, string>();
  const pendingWrites: Array<{ cell: HTMLTableCellElement; isHead: boolean; bg: string; sig: string }> = [];

  const queueCell = (cell: HTMLTableCellElement, isHead: boolean) => {
    const row = cell.parentElement as HTMLElement | null;
    const isNew = !cell.classList.contains(CELL_CLASS);
    const sig = `${row?.className || ""}|${htmlClass}`;
    if (!isNew && cell.dataset.rjSig === sig) return;

    const cacheKey = `${isHead ? "H" : "B"}|${row?.className || ""}|${cell.className}`;
    let bg = bgCache.get(cacheKey);
    if (bg === undefined) {
      if (isNew) {
        cell.dataset.rjOwnBg = getComputedStyle(cell).backgroundColor;
      }
      bg = solidBackground(cell);
      bgCache.set(cacheKey, bg);
    } else if (isNew) {
      cell.dataset.rjOwnBg = "";
    }
    pendingWrites.push({ cell, isHead, bg, sig });
  };

  const headCell = cellAtColumn(headRow, col);
  if (headCell) queueCell(headCell, true);
  for (const body of Array.from(table.tBodies)) {
    const rows = body.rows;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      if (row === headRow) continue;
      const cell = cellAtColumn(row, col);
      if (cell) queueCell(cell, false);
    }
  }

  // Apply all style & class writes in one batch after reads
  for (let i = 0; i < pendingWrites.length; i++) {
    const w = pendingWrites[i];
    if (!w.cell.classList.contains(CELL_CLASS)) {
      w.cell.classList.add(CELL_CLASS);
      if (w.isHead) w.cell.classList.add(HEAD_CLASS);
    }
    w.cell.dataset.rjSig = w.sig;
    w.cell.style.background = w.bg;
  }
}

function scanAll() {
  const htmlClass = document.documentElement.className;
  const tables = document.querySelectorAll("table");
  for (let i = 0; i < tables.length; i++) {
    processTable(tables[i] as HTMLTableElement, htmlClass);
  }
}

function mutationTouchesTable(mutations: MutationRecord[]): boolean {
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i];
    const target = m.target;
    if (target instanceof HTMLElement) {
      const tag = target.tagName;
      if (tag === "TABLE" || tag === "TBODY" || tag === "THEAD" || tag === "TR" || tag === "TD" || tag === "TH") {
        return true;
      }
    }
    if (m.addedNodes && m.addedNodes.length > 0) {
      for (let j = 0; j < m.addedNodes.length; j++) {
        const n = m.addedNodes[j];
        if (n instanceof HTMLElement) {
          const tag = n.tagName;
          if (tag === "TABLE" || tag === "TBODY" || tag === "THEAD" || tag === "TR" || n.querySelector?.("table")) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

let installed = false;

export function installStickyKeyColumns() {
  if (installed || typeof document === "undefined") return;
  installed = true;

  const style = document.createElement("style");
  style.setAttribute("data-rj-sticky-product", "");
  style.textContent = STYLE;
  document.head.appendChild(style);

  // Re-scan after React renders ONLY when table structure changes (not on every input/button hover)
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      requestAnimationFrame(scanAll);
    }, 180);
  };
  new MutationObserver((mutations) => {
    if (mutationTouchesTable(mutations)) schedule();
  }).observe(document.body, {
    childList: true,
    subtree: true,
  });
  // Theme (dark mode) changes repaint the pinned cells.
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  // Passive capture-phase scroll listener using O(1) WeakSet check (zero querySelector on scroll)
  document.addEventListener(
    "scroll",
    ev => {
      const el = ev.target as HTMLElement;
      if (!el || !(el instanceof HTMLElement) || !pinnedScrollContainers.has(el)) return;
      const scrolled = el.scrollLeft > 0;
      const hadAttr = el.hasAttribute("data-rj-scrolled-x");
      if (scrolled && !hadAttr) el.setAttribute("data-rj-scrolled-x", "");
      else if (!scrolled && hadAttr) el.removeAttribute("data-rj-scrolled-x");
    },
    { capture: true, passive: true }
  );

  schedule();
}
