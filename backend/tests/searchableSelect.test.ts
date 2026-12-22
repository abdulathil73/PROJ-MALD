import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";

import {
  extractSelectOptions,
  filterAndRankOptions,
  splitSelectContainerClasses,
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
