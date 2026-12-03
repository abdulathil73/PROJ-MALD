import type { StockEntry } from "../../types/index.js";
import type {
  ExtractedInvoiceHeader,
  InvoiceValidationIssue,
  InvoiceValidationResult,
  MatchedInvoiceItem,
} from "../../types/invoiceReader.types.js";

const TOLERANCE = 1.0;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Find any existing purchase entry in PostgreSQL with the same supplier invoice number
 * for the same supplier.
 */
export function findDuplicateSupplierInvoice(
  invoiceNumber: string | null,
  supplierName: string | null,
  entries: StockEntry[]
): StockEntry | undefined {
  const invClean = (invoiceNumber || "").trim().toLowerCase();
  const suppClean = (supplierName || "").trim().toLowerCase();
  if (!invClean || !suppClean) return undefined;

  return entries.find((e) => {
    if (!e || e.type !== "in") return false;
    const entryPartner = (e.partner || "").trim().toLowerCase();
    if (!entryPartner || entryPartner !== suppClean) return false;

    const existingSuppInv = String((e as any).supplierInvoiceNo || "").trim().toLowerCase();
    const existingInvNo = String(e.invoiceNo || "").trim().toLowerCase();
    if (existingSuppInv && existingSuppInv === invClean) return true;
    if (existingInvNo && existingInvNo === invClean) return true;
    return false;
  });
}

/**
 * Validate extracted invoice header, line items, GST/CGST/SGST/IGST consistency,
 * unmatched products, and duplicate supplier invoice numbers without mutating extracted values.
 */
export function validateExtractedInvoice(opts: {
  header: ExtractedInvoiceHeader;
  matchedItems: MatchedInvoiceItem[];
  resolvedSupplierName: string | null;
  existingEntries: StockEntry[];
}): InvoiceValidationResult {
  const { header, matchedItems, resolvedSupplierName, existingEntries } = opts;
  const errors: InvoiceValidationIssue[] = [];
  const warnings: InvoiceValidationIssue[] = [];

  let linesTaxableSum = 0;
  let linesGstSum = 0;
  let linesTotalSum = 0;

  matchedItems.forEach((item, idx) => {
    const label = item.productName || `Line #${idx + 1}`;
    const qty = item.quantity;
    const rate = item.unitPrice;
    const discount = item.discount ?? 0;

    if (qty === null || qty <= 0) {
      errors.push({
        code: "INVALID_QUANTITY",
        severity: "error",
        lineId: item.lineId,
        field: "quantity",
        message: `Line ${idx + 1} ("${label}") has an invalid or missing quantity (${qty ?? "null"}).`,
      });
    }

    if (rate === null || rate < 0) {
      errors.push({
        code: "INVALID_UNIT_PRICE",
        severity: "error",
        lineId: item.lineId,
        field: "unitPrice",
        message: `Line ${idx + 1} ("${label}") has an invalid or missing unit price (${rate ?? "null"}).`,
      });
    }

    if (!item.matchedProductId) {
      warnings.push({
        code: "UNMATCHED_PRODUCT",
        severity: "warning",
        lineId: item.lineId,
        field: "matchedProductId",
        message: `Line ${idx + 1} ("${label}") is unmatched (${item.confidence}% confidence). Select a catalogue product manually.`,
      });
    }

    const baseAmount = Math.max(0, (qty || 0) * (rate || 0) - discount);
    const computedGst =
      item.gstAmount !== null
        ? item.gstAmount
        : item.gstPercent !== null
        ? round2((baseAmount * item.gstPercent) / 100)
        : 0;
    const computedLineWithTax = round2(baseAmount + computedGst);

    if (item.gstPercent !== null && item.gstAmount !== null) {
      const expectedGst = round2((baseAmount * item.gstPercent) / 100);
      if (Math.abs(expectedGst - item.gstAmount) > TOLERANCE) {
        warnings.push({
          code: "LINE_GST_MISMATCH",
          severity: "warning",
          lineId: item.lineId,
          field: "gstAmount",
          message: `Line ${idx + 1} ("${label}"): extracted GST (${item.gstAmount}) differs from ${item.gstPercent}% of ${round2(baseAmount)} (${expectedGst}).`,
        });
      }
    }

    if (item.lineTotal !== null) {
      const matchesWithTax = Math.abs(item.lineTotal - computedLineWithTax) <= TOLERANCE;
      const matchesPreTax = Math.abs(item.lineTotal - round2(baseAmount)) <= TOLERANCE;
      if (!matchesWithTax && !matchesPreTax) {
        warnings.push({
          code: "LINE_TOTAL_MISMATCH",
          severity: "warning",
          lineId: item.lineId,
          field: "lineTotal",
          message: `Line ${idx + 1} ("${label}"): extracted line total (${item.lineTotal}) differs from computed (${computedLineWithTax}).`,
        });
      }
    }

    linesTaxableSum += baseAmount;
    linesGstSum += computedGst;
    linesTotalSum += item.lineTotal !== null ? item.lineTotal : computedLineWithTax;
  });

  linesTaxableSum = round2(linesTaxableSum);
  linesGstSum = round2(linesGstSum);
  linesTotalSum = round2(linesTotalSum);

  // Subtotal check
  if (header.subtotal !== null && Math.abs(header.subtotal - linesTaxableSum) > TOLERANCE) {
    warnings.push({
      code: "SUBTOTAL_MISMATCH",
      severity: "warning",
      field: "subtotal",
      message: `Extracted subtotal (${header.subtotal}) differs from sum of line taxable totals (${linesTaxableSum}).`,
    });
  }

  // CGST / SGST / IGST consistency checks
  const cgst = header.cgst ?? 0;
  const sgst = header.sgst ?? 0;
  const igst = header.igst ?? 0;
  const headerTaxSum = round2(cgst + sgst + igst);

  if ((cgst > 0 || sgst > 0) && igst > 0) {
    errors.push({
      code: "GST_STRUCTURE_CONFLICT",
      severity: "error",
      field: "igst",
      message: `Invalid GST structure: both intra-state (CGST ${cgst} + SGST ${sgst}) and inter-state (IGST ${igst}) taxes are non-zero.`,
    });
  }

  if ((cgst > 0 || sgst > 0) && Math.abs(cgst - sgst) > TOLERANCE) {
    warnings.push({
      code: "CGST_SGST_UNEQUAL",
      severity: "warning",
      field: "cgst",
      message: `CGST (${cgst}) and SGST (${sgst}) are usually equal in intra-state GST invoices.`,
    });
  }

  if (
    header.supplierGstin &&
    header.customerGstin &&
    header.supplierGstin.length >= 2 &&
    header.customerGstin.length >= 2
  ) {
    const supState = header.supplierGstin.slice(0, 2);
    const custState = header.customerGstin.slice(0, 2);
    if (/^\d{2}$/.test(supState) && /^\d{2}$/.test(custState)) {
      if (supState === custState && igst > 0) {
        warnings.push({
          code: "INTRASTATE_WITH_IGST",
          severity: "warning",
          field: "igst",
          message: `Supplier (${supState}) and Customer (${custState}) share the same GST state code, yet IGST (${igst}) is applied.`,
        });
      } else if (supState !== custState && (cgst > 0 || sgst > 0)) {
        warnings.push({
          code: "INTERSTATE_WITH_CGST_SGST",
          severity: "warning",
          field: "cgst",
          message: `Supplier (${supState}) and Customer (${custState}) are in different states, yet CGST/SGST is applied instead of IGST.`,
        });
      }
    }
  }

  if (headerTaxSum > 0 && linesGstSum > 0 && Math.abs(headerTaxSum - linesGstSum) > TOLERANCE) {
    warnings.push({
      code: "TAX_TOTAL_MISMATCH",
      severity: "warning",
      field: "cgst",
      message: `Header GST sum (${headerTaxSum}) differs from sum of line GST amounts (${linesGstSum}).`,
    });
  }

  // Grand total check
  const effectiveSubtotal = header.subtotal ?? linesTaxableSum;
  const effectiveTax = headerTaxSum > 0 ? headerTaxSum : linesGstSum;
  const computedGrandTotal = round2(
    effectiveSubtotal +
      effectiveTax +
      (header.additionalCharges ?? 0) -
      (header.discount ?? 0)
  );

  if (header.grandTotal !== null && Math.abs(header.grandTotal - computedGrandTotal) > TOLERANCE) {
    warnings.push({
      code: "GRAND_TOTAL_MISMATCH",
      severity: "warning",
      field: "grandTotal",
      message: `Extracted grand total (${header.grandTotal}) differs from computed total (${computedGrandTotal}).`,
    });
  }

  // Duplicate invoice number check for the supplier
  const duplicateEntry = findDuplicateSupplierInvoice(
    header.invoiceNumber,
    resolvedSupplierName || header.supplierName,
    existingEntries
  );

  if (duplicateEntry) {
    errors.push({
      code: "DUPLICATE_SUPPLIER_INVOICE",
      severity: "error",
      field: "invoiceNumber",
      message: `Duplicate invoice detected: supplier "${resolvedSupplierName || header.supplierName}" already has purchase invoice "${header.invoiceNumber}" (Entry ${duplicateEntry.invoiceNo || duplicateEntry.id}).`,
    });
  }

  return {
    isValid: errors.length === 0,
    hasDuplicates: Boolean(duplicateEntry),
    duplicateEntryId: duplicateEntry?.id,
    errors,
    warnings,
    computed: {
      linesTaxableSum,
      linesGstSum,
      linesTotalSum,
      headerTaxSum,
      computedGrandTotal,
    },
  };
}
