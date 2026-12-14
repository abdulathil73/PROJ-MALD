import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeUsdContraAmounts,
  DEFAULT_USD_CONTRA_RATE,
  formatVoucherTypeLabel,
  getVoucherUsdDisplayInfo,
  USD_CONTRA_ACCOUNTS,
} from "../../frontend/src/app/utils/voucherUtils.js";
import { pickExtra, rowToVoucher, VOUCHER_KNOWN_KEYS } from "../db/mappers.js";

describe("USD Contra Voucher utilities", () => {
  it("computes MVR equivalent from USD amount and exchange rate", () => {
    const res = computeUsdContraAmounts({ usdAmount: "1000", exchangeRate: "15.42" });
    assert.equal(res.usdAmount, 1000);
    assert.equal(res.exchangeRate, 15.42);
    assert.equal(res.mvrAmount, 15420);
  });

  it("supports custom exchange rates and rounds to 2 decimal places", () => {
    const res = computeUsdContraAmounts({ usdAmount: "123.456", exchangeRate: "18.55" });
    assert.equal(res.usdAmount, 123.46);
    assert.equal(res.exchangeRate, 18.55);
    assert.equal(res.mvrAmount, 2290.18);
  });

  it("falls back to default MMA rate and clamps invalid/negative USD to 0", () => {
    const res = computeUsdContraAmounts({ usdAmount: "-50", exchangeRate: "" });
    assert.equal(res.usdAmount, 0);
    assert.equal(res.exchangeRate, DEFAULT_USD_CONTRA_RATE);
    assert.equal(res.mvrAmount, 0);
  });

  it("formats labels for all voucher types including usd_contra", () => {
    assert.equal(formatVoucherTypeLabel("payment"), "Payment");
    assert.equal(formatVoucherTypeLabel("receipt"), "Receipt");
    assert.equal(formatVoucherTypeLabel("contra"), "Contra");
    assert.equal(formatVoucherTypeLabel("usd_contra"), "USD Contra");
    assert.equal(formatVoucherTypeLabel("journal"), "Journal");
  });

  it("returns USD display metadata for usd_contra vouchers (explicit and derived)", () => {
    const explicit = getVoucherUsdDisplayInfo({
      type: "usd_contra",
      amount: 15420,
      usdAmount: 1000,
      exchangeRate: 15.42,
    });
    assert.deepEqual(explicit, {
      isUsdContra: true,
      usdAmount: 1000,
      exchangeRate: 15.42,
      mvrAmount: 15420,
    });

    const derived = getVoucherUsdDisplayInfo({
      type: "usd_contra",
      amount: 7710,
      exchangeRate: 15.42,
    });
    assert.equal(derived.isUsdContra, true);
    assert.equal(derived.usdAmount, 500);
    assert.equal(derived.mvrAmount, 7710);

    const standardContra = getVoucherUsdDisplayInfo({
      type: "contra",
      amount: 5000,
    });
    assert.equal(standardContra.isUsdContra, false);
    assert.equal(standardContra.usdAmount, 0);
    assert.equal(standardContra.mvrAmount, 5000);
  });

  it("exposes default USD bank & cash accounts", () => {
    assert.ok(USD_CONTRA_ACCOUNTS.length >= 3);
    assert.ok(USD_CONTRA_ACCOUNTS.some((a) => a.includes("USD")));
  });
});

describe("USD Contra Voucher DB mapping & integration wiring", () => {
  it("persists and restores currency, usdAmount, and exchangeRate via extra JSONB", () => {
    const payload = {
      id: "vch-1",
      voucherNo: "UCN-2026-0001",
      type: "usd_contra" as const,
      date: "2026-12-14",
      debitAccount: "BML USD Bank A/C",
      creditAccount: "USD Petty Cash Account",
      amount: 15420,
      mode: "bank" as const,
      referenceNo: "TT-8821",
      narration: "USD transfer",
      currency: "USD" as const,
      usdAmount: 1000,
      exchangeRate: 15.42,
    };

    const extra = pickExtra(payload, VOUCHER_KNOWN_KEYS);
    assert.deepEqual(extra, {
      currency: "USD",
      usdAmount: 1000,
      exchangeRate: 15.42,
    });

    const restored = rowToVoucher({
      id: payload.id,
      voucher_no: payload.voucherNo,
      type: payload.type,
      date: payload.date,
      debit_account: payload.debitAccount,
      credit_account: payload.creditAccount,
      amount: payload.amount,
      mode: payload.mode,
      reference_no: payload.referenceNo,
      narration: payload.narration,
      extra,
    });

    assert.equal(restored.type, "usd_contra");
    assert.equal(restored.voucherNo, "UCN-2026-0001");
    assert.equal(restored.currency, "USD");
    assert.equal(restored.usdAmount, 1000);
    assert.equal(restored.exchangeRate, 15.42);
    assert.equal(restored.amount, 15420);
  });

  it("wires USD Contra Voucher across backend, navigation, permissions, and reports", () => {
    const root = process.cwd();
    const checkContains = (relPath: string, needle: string) => {
      const content = fs.readFileSync(path.join(root, relPath), "utf8");
      assert.ok(content.includes(needle), `Expected ${relPath} to include ${JSON.stringify(needle)}`);
    };

    checkContains("backend/db/database.ts", "usd_contra: \"UCN\"");
    checkContains("backend/routes/vouchers.routes.ts", "type === \"usd_contra\"");
    checkContains("frontend/src/app/components/layout/Sidebar.tsx", "vouchers-usd-contra");
    checkContains("frontend/src/app/components/layout/TopHeader.tsx", "vouchers-usd-contra");
    checkContains("frontend/src/app/pages/MasterConsoleView.tsx", "vouchers-usd-contra");
    checkContains("frontend/src/app/pages/VouchersPage.tsx", "vouchers-usd-contra");
    checkContains("frontend/src/app/pages/ReportsPage.tsx", "usd_contra");
    checkContains("frontend/src/app/App.tsx", "vouchers-usd-contra");
  });
});
