import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  formatDDMMYYYY,
  formatDateTimeDDMMYYYY,
  parseCustomDateString,
} from "../../frontend/src/app/utils/appUtils.ts";
import { formatAccessDate } from "../../frontend/src/app/utils/userAccess.ts";

test("formatDDMMYYYY formats ISO, DD/MM/YYYY, compact digits, and Date objects as dd/mm/yyyy", () => {
  assert.equal(formatDDMMYYYY("2026-12-14"), "14/12/2026");
  assert.equal(formatDDMMYYYY("2026-12-14T00:00:00.000Z"), "14/12/2026");
  assert.equal(formatDDMMYYYY("5/4/2027"), "05/04/2027");
  assert.equal(formatDDMMYYYY("14122026"), "14/12/2026");
  assert.equal(formatDDMMYYYY("141226"), "14/12/2026");
  assert.equal(formatDDMMYYYY(new Date(2026, 0, 9)), "09/01/2026");
  assert.equal(formatDDMMYYYY(""), "");
});

test("formatDateTimeDDMMYYYY and formatAccessDate render dd/mm/yyyy HH:MM", () => {
  const sample = new Date(2026, 11, 14, 9, 5);
  assert.equal(formatDateTimeDDMMYYYY(sample), "14/12/2026 09:05");
  assert.equal(formatAccessDate(sample.toISOString()), "14/12/2026 09:05");
});

test("parseCustomDateString parses dd/mm/yyyy variants to ISO and rejects invalid calendar dates", () => {
  assert.equal(parseCustomDateString("14/12/2026", ""), "2026-12-14");
  assert.equal(parseCustomDateString("5/3/2027", ""), "2027-03-05");
  assert.equal(parseCustomDateString("14122026", ""), "2026-12-14");
  assert.equal(parseCustomDateString("141226", ""), "2026-12-14");
  assert.equal(parseCustomDateString("2027-01-15", ""), "2027-01-15");
  // Invalid calendar date (Feb 31) falls back safely instead of producing invalid ISO
  assert.equal(parseCustomDateString("31/02/2026", "2026-12-14"), "2026-12-14");
  assert.equal(parseCustomDateString("99/99/2026", ""), "");
});

test("no UI component renders a raw visible <input type=\"date\"> outside DDMMYYYYDateInput", () => {
  const root = path.resolve("frontend/src/app");
  const offenders: string[] = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && full.endsWith(".tsx")) {
        if (entry.name === "SharedWidgets.tsx") continue;
        const src = fs.readFileSync(full, "utf8");
        if (/<input\b[^>]*\btype\s*=\s*["']date["']/.test(src)) {
          offenders.push(path.relative(root, full));
        }
      }
    }
  };

  walk(root);
  assert.deepEqual(offenders, []);
});
