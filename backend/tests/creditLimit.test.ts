import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatCreditLimitForEdit,
  parseOptionalCreditAmount,
  parseOptionalCreditDays,
  sanitizeCreditAmountInput,
  sanitizeCreditDaysInput,
} from "../../frontend/src/app/utils/creditLimitUtils.js";

describe("Customer & Supplier Credit Limit input handling (blank default + accepts 0)", () => {
  it("keeps Credit Limit Days blank when cleared and explicitly accepts 0", () => {
    assert.equal(sanitizeCreditDaysInput(""), "");
    assert.equal(sanitizeCreditDaysInput("   "), "");
    assert.equal(sanitizeCreditDaysInput("0"), "0");
    assert.equal(sanitizeCreditDaysInput("30"), "30");
    assert.equal(sanitizeCreditDaysInput("-15"), "15");
    assert.equal(parseOptionalCreditDays(""), 0);
    assert.equal(parseOptionalCreditDays("0"), 0);
    assert.equal(parseOptionalCreditDays(0), 0);
    assert.equal(parseOptionalCreditDays("45"), 45);
  });

  it("keeps Credit Limit Amount blank when cleared and explicitly accepts 0 and decimals", () => {
    assert.equal(sanitizeCreditAmountInput(""), "");
    assert.equal(sanitizeCreditAmountInput("   "), "");
    assert.equal(sanitizeCreditAmountInput("0"), "0");
    assert.equal(sanitizeCreditAmountInput("0."), "0.");
    assert.equal(sanitizeCreditAmountInput("0.5"), "0.5");
    assert.equal(sanitizeCreditAmountInput(".5"), "0.5");
    assert.equal(sanitizeCreditAmountInput("50000.75"), "50000.75");
    assert.equal(parseOptionalCreditAmount(""), 0);
    assert.equal(parseOptionalCreditAmount("0"), 0);
    assert.equal(parseOptionalCreditAmount("0.00"), 0);
    assert.equal(parseOptionalCreditAmount("12500.5"), 12500.5);
  });

  it("formats existing record credit limits cleanly for edit forms", () => {
    assert.equal(formatCreditLimitForEdit(undefined), "");
    assert.equal(formatCreditLimitForEdit(null), "");
    assert.equal(formatCreditLimitForEdit(0), "");
    assert.equal(formatCreditLimitForEdit(30), "30");
    assert.equal(formatCreditLimitForEdit(75000.5), "75000.5");
  });
});
