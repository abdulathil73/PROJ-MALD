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
  // The cell's own colour was saved before we painted it; read the rest of the chain live.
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

function pinCell(cell: HTMLTableCellElement, isHead: boolean) {
  if (!cell.classList.contains(CELL_CLASS)) {
    // Remember the cell's own colour (before we paint over it) so tints set on the cell are kept.
    cell.dataset.rjOwnBg = getComputedStyle(cell).backgroundColor;
    cell.classList.add(CELL_CLASS);
    if (isHead) cell.classList.add(HEAD_CLASS);
  }
  const row = cell.parentElement as HTMLElement | null;
  // Repaint only when the row's look changed (e.g. a row tint or theme switch).
  const signature = `${row?.className || ""}|${document.documentElement.className}`;
  if (cell.dataset.rjSig === signature) return;
  cell.dataset.rjSig = signature;
  cell.style.background = solidBackground(cell);
}

function processTable(table: HTMLTableElement) {
  if (table.hasAttribute("data-no-sticky-product")) return;
  const headRow =
    (table.tHead && table.tHead.rows[table.tHead.rows.length - 1]) ||
    (table.rows[0] && Array.from(table.rows[0].cells).every(c => c.tagName === "TH") ? table.rows[0] : null);
  if (!headRow) return;
  const col = findKeyColumn(headRow);
  if (col < 0) return;
  const headCell = cellAtColumn(headRow, col);
  if (headCell) pinCell(headCell, true);
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      if (row === headRow) continue;
      const cell = cellAtColumn(row, col);
      if (cell) pinCell(cell, false);
    }
  }
}

function scanAll() {
  document.querySelectorAll("table").forEach(t => processTable(t as HTMLTableElement));
}

let installed = false;

export function installStickyKeyColumns() {
  if (installed || typeof document === "undefined") return;
  installed = true;

  const style = document.createElement("style");
  style.setAttribute("data-rj-sticky-product", "");
  style.textContent = STYLE;
  document.head.appendChild(style);

  // Re-scan after React renders, at most a few times a second.
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      requestAnimationFrame(scanAll);
    }, 120);
  };
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  // Theme (dark mode) changes repaint the pinned cells.
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  // Show a soft edge shadow only once the table has been scrolled sideways.
  document.addEventListener(
    "scroll",
    ev => {
      const el = ev.target as HTMLElement;
      if (!el || !(el instanceof HTMLElement) || !el.querySelector(`.${CELL_CLASS}`)) return;
      if (el.scrollLeft > 0) el.setAttribute("data-rj-scrolled-x", "");
      else el.removeAttribute("data-rj-scrolled-x");
    },
    true
  );

  schedule();
}
