import type { Godown, StockEntry } from "../types";

export type StockTransferSourceStatus = "delivered" | "not_delivered";
export type StockTransferDestinationStatus = "received" | "not_received";

export interface StockTransferLegStatus {
  hasExplicitLegStatus: boolean;
  sourceStatus: StockTransferSourceStatus;
  destinationStatus: StockTransferDestinationStatus;
  isSourceDelivered: boolean;
  isDestinationReceived: boolean;
  overallDeliveryStatus: "delivered" | "not_delivered";
  fromGodown: string;
  toGodown: string;
}

function cleanGodownCode(raw?: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s === "1" || s.toLowerCase() === "godown 1") return "A";
  return s.replace(/^Godown\s+#?/i, "").trim();
}

/**
 * Resolves Source Godown (Delivered / Not Delivered) and Destination Godown (Received / Not Received)
 * statuses for a Stock Transfer entry.
 *
 * Legacy stock transfers saved before dual-leg tracking (both fields undefined) were immediately
 * applied to both godowns on creation, so they resolve to delivered + received to preserve historical stock.
 * Any transfer with explicit leg fields moves each godown independently when marked Delivered / Received.
 */
export function getStockTransferLegStatus(entry?: Partial<StockEntry> | null): StockTransferLegStatus {
  const anyE = (entry || {}) as Record<string, any>;
  const rawSrc = anyE.sourceDeliveryStatus;
  const rawDst = anyE.destinationReceiveStatus;
  const hasExplicitLegStatus = rawSrc !== undefined || rawDst !== undefined;

  const sourceStatus: StockTransferSourceStatus =
    rawSrc === "delivered" || rawSrc === "not_delivered"
      ? rawSrc
      : hasExplicitLegStatus
      ? "not_delivered"
      : "delivered";

  const destinationStatus: StockTransferDestinationStatus =
    rawDst === "received" || rawDst === "not_received"
      ? rawDst
      : hasExplicitLegStatus
      ? "not_received"
      : "received";

  const isSourceDelivered = sourceStatus === "delivered";
  const isDestinationReceived = destinationStatus === "received";

  let fromGodown = cleanGodownCode(anyE.fromGodown || entry?.items?.[0]?.godown || entry?.godown);
  let toGodown = cleanGodownCode(anyE.targetGodown || (entry?.items?.[0] as any)?.targetGodown);

  if ((!fromGodown || !toGodown) && entry?.partner) {
    const m = String(entry.partner).match(/Godown\s*#?([A-Za-z0-9_\-]+)\s*(?:➔|->|to)\s*Godown\s*#?([A-Za-z0-9_\-]+)/i);
    if (m) {
      if (!fromGodown) fromGodown = cleanGodownCode(m[1]);
      if (!toGodown) toGodown = cleanGodownCode(m[2]);
    }
  }

  return {
    hasExplicitLegStatus,
    sourceStatus,
    destinationStatus,
    isSourceDelivered,
    isDestinationReceived,
    overallDeliveryStatus: isSourceDelivered && isDestinationReceived ? "delivered" : "not_delivered",
    fromGodown: (fromGodown || "A") as Godown,
    toGodown: (toGodown || "") as Godown,
  };
}
