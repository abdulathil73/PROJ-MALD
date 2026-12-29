import type { Voucher, VoucherType } from "../types";

export const DEFAULT_USD_CONTRA_RATE = 15.42;

// Strictly empty by default: only bank/cash ledgers created in Master Data → Accounts → Ledgers appear.
export const USD_CONTRA_ACCOUNTS: string[] = [];

export function formatVoucherTypeLabel(type?: VoucherType | string): string {
  switch (type) {
    case "payment":
      return "Payment";
    case "receipt":
      return "Receipt";
    case "contra":
      return "Contra";
    case "usd_contra":
      return "USD Contra";
    case "journal":
      return "Journal";
    default:
      return String(type || "Voucher").replace(/_/g, " ");
  }
}

export function computeUsdContraAmounts(params: {
  usdAmount: string | number;
  exchangeRate: string | number;
}): {
  usdAmount: number;
  exchangeRate: number;
  mvrAmount: number;
} {
  const rateRaw = typeof params.exchangeRate === "string" ? parseFloat(params.exchangeRate) : Number(params.exchangeRate);
  const exchangeRate = Number.isFinite(rateRaw) && rateRaw > 0 ? rateRaw : DEFAULT_USD_CONTRA_RATE;

  const usdRaw = typeof params.usdAmount === "string" ? parseFloat(params.usdAmount) : Number(params.usdAmount);
  const usdAmount = Number.isFinite(usdRaw) && usdRaw > 0 ? parseFloat(usdRaw.toFixed(2)) : 0;
  const mvrAmount = parseFloat((usdAmount * exchangeRate).toFixed(2));

  return { usdAmount, exchangeRate, mvrAmount };
}

export function isUsdCurrencyVoucher(v: Partial<Voucher> | null | undefined): boolean {
  if (!v) return false;
  return (
    v.type === "usd_contra" ||
    String(v.currency || "").trim().toUpperCase() === "USD" ||
    Number(v.usdAmount) > 0
  );
}

export function getVoucherUsdDisplayInfo(v: Partial<Voucher> | null | undefined): {
  isUsdContra: boolean;
  usdAmount: number;
  exchangeRate: number;
  mvrAmount: number;
} {
  const isUsdContra = v?.type === "usd_contra";
  const isUsd = isUsdCurrencyVoucher(v);
  const mvrAmount = Number(v?.amount) || 0;
  const exchangeRate = Number(v?.exchangeRate) > 0 ? Number(v?.exchangeRate) : DEFAULT_USD_CONTRA_RATE;
  const usdAmount =
    Number(v?.usdAmount) > 0
      ? Number(v?.usdAmount)
      : isUsd && exchangeRate > 0
      ? parseFloat((mvrAmount / exchangeRate).toFixed(2))
      : 0;
  return { isUsdContra, usdAmount, exchangeRate, mvrAmount };
}
