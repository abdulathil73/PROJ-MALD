import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";

import {
  extractSelectOptions,
  filterAndRankOptions,
  shouldOpenDropdownOnTrigger,
  splitSelectContainerClasses,
  stepInlineTypeahead,
} from "../../frontend/src/app/components/SearchableSelect.tsx";

test("extractSelectOptions reads options, optgroups, fragments, and disabled flags cleanly", () => {
  const tree = React.createElement(
    React.Fragment,
    null,
    React.createElement("option", { value: "" }, "-- Select GRN --"),
    React.createElement(
      "optgroup",
      { label: "Active" },
      React.createElement("option", { value: "g1" }, "Godown CGD"),
      React.createElement("option", { value: "g2", disabled: true }, "Godown CGP")
    ),
    false && React.createElement("option", { value: "hidden" }, "Hidden")
  );

  const opts = extractSelectOptions(tree);
  assert.deepEqual(opts, [
    { value: "", label: "-- Select GRN --", group: undefined, disabled: false },
    { value: "g1", label: "Godown CGD", group: "Active", disabled: false },
    { value: "g2", label: "Godown CGP", group: "Active", disabled: true },
  ]);
});

test("filterAndRankOptions ranks startsWith ahead of includes and lists all options before typing", () => {
  const opts = [
    { value: "1", label: "Red Onion" },
    { value: "2", label: "Onion Powder" },
    { value: "3", label: "Basmati Rice" },
  ];

  assert.equal(filterAndRankOptions(opts, "Red Onion", "Red Onion").length, 3);
  assert.deepEqual(
    filterAndRankOptions(opts, "oni", "Red Onion").map((o) => o.label),
    ["Onion Powder", "Red Onion"]
  );
  assert.deepEqual(
    filterAndRankOptions(opts, "rice", "").map((o) => o.label),
    ["Basmati Rice"]
  );
});

test("splitSelectContainerClasses separates layout width utilities from input styling utilities", () => {
  const { wrapperClasses, inputClasses } = splitSelectContainerClasses(
    "w-full sm:w-60 min-w-[200px] px-2 py-1 border border-border rounded-lg bg-input-background text-xs font-bold"
  );
  assert.equal(wrapperClasses, "w-full sm:w-60 min-w-[200px]");
  assert.equal(
    inputClasses,
    "px-2 py-1 border border-border rounded-lg bg-input-background text-xs font-bold"
  );
});

test("Zero native <select> elements remain in frontend TSX files and selection dropdown arrows are removed", () => {
  const root = path.resolve("frontend/src/app");
  const searchableFile = path.resolve("frontend/src/app/components/SearchableSelect.tsx");

  function walk(d: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) out.push(...walk(p));
      else if (entry.isFile() && p.endsWith(".tsx")) out.push(p);
    }
    return out;
  }

  for (const file of walk(root)) {
    if (path.resolve(file) === searchableFile) continue;
    const content = fs.readFileSync(file, "utf8");
    assert.equal(
      /<select\b/.test(content),
      false,
      `Found unconverted native <select> in ${path.relative(process.cwd(), file)}`
    );
  }

  // Verify ChevronDown arrows are removed from selection components
  const noArrowFiles = [
    "frontend/src/app/components/SearchableSelect.tsx",
    "frontend/src/app/pages/SalesPage.tsx",
    "frontend/src/app/pages/PurchasePage.tsx",
    "frontend/src/app/pages/LogisticsPage.tsx",
    "frontend/src/app/pages/CostingPage.tsx",
  ];
  for (const rel of noArrowFiles) {
    const content = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(
      /<ChevronDown\b/.test(content),
      false,
      `Found dropdown arrow <ChevronDown> in ${rel}`
    );
  }
});

test("stepInlineTypeahead fills matching category inline on alphabet keypress, switches on new alphabet, and cycles matching letter options on ArrowDown/ArrowUp", () => {
  const categories = [
    "Rice&Flour",
    "Dhal",
    "Masala",
    "Spices",
    "Food Stuff",
    "Dry Fruits",
    "Sauces",
    "Dairy Products",
    "Packing Items",
  ];

  // Initial empty state -> press 'd' => fills 'Dhal' inline
  let st = stepInlineTypeahead(
    categories,
    { activeLetter: "", matchIndex: 0, displayedValue: "" },
    { type: "char", char: "d" }
  );
  assert.equal(st.displayedValue, "Dhal");
  assert.equal(st.activeLetter, "d");

  // Press Down Arrow => next category starting with 'D' ('Dry Fruits'), then 'Dairy Products', then wraps to 'Dhal'
  st = stepInlineTypeahead(categories, st, { type: "next" });
  assert.equal(st.displayedValue, "Dry Fruits");
  st = stepInlineTypeahead(categories, st, { type: "next" });
  assert.equal(st.displayedValue, "Dairy Products");
  st = stepInlineTypeahead(categories, st, { type: "next" });
  assert.equal(st.displayedValue, "Dhal");

  // Press Up Arrow => previous category starting with 'D' ('Dairy Products')
  st = stepInlineTypeahead(categories, st, { type: "prev" });
  assert.equal(st.displayedValue, "Dairy Products");

  // Press another alphabet 'r' => jumps immediately to 'Rice&Flour'
  st = stepInlineTypeahead(categories, st, { type: "char", char: "r" });
  assert.equal(st.displayedValue, "Rice&Flour");
  assert.equal(st.activeLetter, "r");

  // Press 's' => jumps to 'Spices', then Down Arrow => 'Sauces'
  st = stepInlineTypeahead(categories, st, { type: "char", char: "s" });
  assert.equal(st.displayedValue, "Spices");
  st = stepInlineTypeahead(categories, st, { type: "next" });
  assert.equal(st.displayedValue, "Sauces");

  // Press 'p' right after 's' => jumps to 'Packing Items' (not trapped on 'Spices')
  st = stepInlineTypeahead(categories, st, { type: "char", char: "p" });
  assert.equal(st.displayedValue, "Packing Items");

  // Press unmatched letter 'z' => keeps current category intact
  st = stepInlineTypeahead(categories, st, { type: "char", char: "z" });
  assert.equal(st.displayedValue, "Packing Items");

  // Without an active letter, Down Arrow cycles through full list
  let browse = stepInlineTypeahead(
    categories,
    { activeLetter: "", matchIndex: 0, displayedValue: "Dhal" },
    { type: "next" }
  );
  assert.equal(browse.displayedValue, "Masala");

  // Verify MasterConsoleView uses InlineTypeaheadSelect for Item Creation Category fields
  const masterSrc = fs.readFileSync(
    path.resolve("frontend/src/app/pages/MasterConsoleView.tsx"),
    "utf8"
  );
  const inlineCount = (masterSrc.match(/<InlineTypeaheadSelect\b/g) || []).length;
  assert.equal(inlineCount, 6, "All 6 Item Creation Category inputs in MasterConsoleView must use InlineTypeaheadSelect");
});

test("Select/SearchableSelect never auto-open dropdowns on programmatic focus and App auto-focus does not steal page focus", () => {
  const selectSrc = fs.readFileSync(
    path.resolve("frontend/src/app/components/SearchableSelect.tsx"),
    "utf8"
  );
  assert.equal(
    selectSrc.includes("if (e.relatedTarget !== null) setOpen(true)"),
    false,
    "SearchableSelect/Select must not pop open dropdown on programmatic focus"
  );

  const appSrc = fs.readFileSync(
    path.resolve("frontend/src/app/App.tsx"),
    "utf8"
  );
  assert.equal(
    appSrc.includes("Automatically focus the first visible input field whenever user navigates to ANY feature page"),
    false,
    "Duplicate global auto-focus effect in App.tsx must remain removed"
  );
  assert.equal(
    appSrc.includes("mainEl.contains(currentActive)"),
    true,
    "Global auto-focus in App.tsx must never steal focus already inside <main>"
  );

  const masterSrc = fs.readFileSync(
    path.resolve("frontend/src/app/pages/MasterConsoleView.tsx"),
    "utf8"
  );
  assert.equal(
    masterSrc.includes("showPicker?.()"),
    false,
    "MasterConsoleView <Select> components must not call native showPicker()"
  );
  assert.equal(
    masterSrc.includes("document.querySelectorAll<HTMLInputElement"),
    false,
    "MasterConsoleView must not run unscoped document.querySelectorAll focus that steals focus to TopHeader"
  );

  const salesSrc = fs.readFileSync(
    path.resolve("frontend/src/app/pages/SalesPage.tsx"),
    "utf8"
  );
  assert.equal(
    salesSrc.includes("Automatically focus first input field (Customer or Item search)"),
    false,
    "Duplicate transactionType focus effect in SalesPage must stay removed so Stock Transfer does not jump to product search"
  );
  assert.equal(
    salesSrc.includes("sourceGodownInputRef.current"),
    true,
    "Stock Transfer must focus SOURCE GODOWN (FROM) first"
  );
});

test("shouldOpenDropdownOnTrigger enforces type-only opening when openOnlyOnType is enabled", () => {
  // Default (openOnlyOnType = false): click, arrow, clear, and input all open normally
  assert.equal(shouldOpenDropdownOnTrigger("click", false), true);
  assert.equal(shouldOpenDropdownOnTrigger("arrow", false), true);
  assert.equal(shouldOpenDropdownOnTrigger("clear", false), true);
  assert.equal(shouldOpenDropdownOnTrigger("input", false, ""), true);
  assert.equal(shouldOpenDropdownOnTrigger("input", false, "a"), true);

  // Purchase type-only mode (openOnlyOnType = true): ONLY non-empty typed input opens the dropdown
  assert.equal(shouldOpenDropdownOnTrigger("click", true), false);
  assert.equal(shouldOpenDropdownOnTrigger("arrow", true), false);
  assert.equal(shouldOpenDropdownOnTrigger("clear", true), false);
  assert.equal(shouldOpenDropdownOnTrigger("input", true, ""), false);
  assert.equal(shouldOpenDropdownOnTrigger("input", true, "   "), false);
  assert.equal(shouldOpenDropdownOnTrigger("input", true, "r"), true);
  assert.equal(shouldOpenDropdownOnTrigger("input", true, "CGD"), true);
});

test("All dropdowns across Purchase features (PO, GRN, Billing, Debit Note, Spoilage, Purchase PDF Reader) open ONLY when user types", () => {
  const purchaseSrc = fs.readFileSync(
    path.resolve("frontend/src/app/pages/PurchasePage.tsx"),
    "utf8"
  );

  // Zero unconditional setShow*Suggestions(true) calls in PurchasePage
  const unconditionalOpens = purchaseSrc.match(/setShow\w*Suggestions\(true\)/g) || [];
  assert.deepEqual(
    unconditionalOpens,
    [],
    "PurchasePage must never open any suggestion dropdown unconditionally (on focus, click, arrow, or validation)"
  );

  // Every <Select> in PurchasePage must pass openOnlyOnType
  const purchaseSelectTags = purchaseSrc.match(/<Select\b[\s\S]*?>/g) || [];
  assert.equal(purchaseSelectTags.length, 5, "Expected 5 <Select> components in PurchasePage");
  for (const tag of purchaseSelectTags) {
    assert.equal(
      /\bopenOnlyOnType\b/.test(tag),
      true,
      `PurchasePage <Select> missing openOnlyOnType: ${tag.slice(0, 120)}`
    );
  }

  // Every custom suggestion list in PurchasePage must require non-empty typed query
  assert.equal(
    purchaseSrc.includes("showSupplierSuggestions && supplierSearch.trim().length > 0 && supplierSuggestions.length > 0"),
    true,
    "Supplier suggestions in PurchasePage must require non-empty typed search"
  );
  assert.equal(
    purchaseSrc.includes("showPurchasePersonSuggestions && purchasePerson.trim().length > 0 && filteredPurchasePersonsList.length > 0"),
    true,
    "Purchase staff suggestions in PurchasePage must require non-empty typed search"
  );
  assert.equal(
    purchaseSrc.includes("showSuggestions && productSearch.trim().length > 0 && suggestions.length > 0"),
    true,
    "Product suggestions in PurchasePage must require non-empty typed search"
  );
  assert.equal(
    purchaseSrc.includes('showGodownSuggestions && String(godown || "").trim().length > 0 && filteredGodowns.length > 0'),
    true,
    "Godown suggestions in PurchasePage must require non-empty typed search"
  );

  // PurchaseSpoilagePage checks
  const spoilageSrc = fs.readFileSync(
    path.resolve("frontend/src/app/pages/PurchaseSpoilagePage.tsx"),
    "utf8"
  );
  assert.deepEqual(
    spoilageSrc.match(/setShowSuggestions\(true\)/g) || [],
    [],
    "PurchaseSpoilagePage must never open product suggestions unconditionally"
  );
  const spoilageSelectTags = spoilageSrc.match(/<Select\b[\s\S]*?>/g) || [];
  assert.equal(spoilageSelectTags.length, 3, "Expected 3 <Select> components in PurchaseSpoilagePage");
  for (const tag of spoilageSelectTags) {
    assert.equal(
      /\bopenOnlyOnType\b/.test(tag),
      true,
      `PurchaseSpoilagePage <Select> missing openOnlyOnType: ${tag.slice(0, 120)}`
    );
  }
  assert.equal(
    spoilageSrc.includes("showSuggestions && productSearch.trim().length > 0 && filteredProducts.length > 0"),
    true,
    "Product suggestions in PurchaseSpoilagePage must require non-empty typed search"
  );

  // Purchase mode in AIPdfInvoiceModal checks
  const pdfSrc = fs.readFileSync(
    path.resolve("frontend/src/app/components/AIPdfInvoiceModal.tsx"),
    "utf8"
  );
  const pdfSelectTags = pdfSrc.match(/<Select\b[\s\S]*?>/g) || [];
  // 1 Sales-only Customer Select + 8 Purchase-aware Selects (Supplier + 7 shared Selects with openOnlyOnType={!isSalesMode})
  const purchaseAwarePdfSelects = pdfSelectTags.filter((tag) => /\bopenOnlyOnType\b/.test(tag));
  assert.equal(
    purchaseAwarePdfSelects.length,
    8,
    "All 8 Purchase-mode <Select> fields in AIPdfInvoiceModal must pass openOnlyOnType"
  );
});
