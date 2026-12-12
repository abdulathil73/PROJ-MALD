// Shipment progress steps for Logistics entries, in the order a consignment moves.
// Only the last step ("delivered") counts as delivered; every earlier step is still upcoming.
// The step is stored on the entry as `logisticsStage` (kept in the entry's extra JSON on the server),
// and `deliveryStatus` is kept in sync so existing filters, badges and widgets keep working.

export type LogisticsStage = "to_be_loaded" | "in_transit" | "arrived" | "not_tallied" | "tallied" | "delivered";

export const LOGISTICS_STAGES: { id: LogisticsStage; label: string; short: string; active: string; badge: string }[] = [
  { id: "to_be_loaded", label: "To Be Loaded", short: "TO BE LOADED", active: "bg-slate-600 text-white border-slate-500", badge: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/40" },
  { id: "in_transit", label: "Transit Vessel", short: "TRANSIT VESSEL", active: "bg-sky-600 text-white border-sky-500", badge: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40" },
  { id: "arrived", label: "Arrived", short: "ARRIVED", active: "bg-indigo-600 text-white border-indigo-500", badge: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/40" },
  { id: "not_tallied", label: "Not Tallied", short: "NOT TALLIED", active: "bg-amber-600 text-white border-amber-500", badge: "bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40" },
  { id: "tallied", label: "Tallied", short: "TALLIED", active: "bg-teal-600 text-white border-teal-500", badge: "bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/40" },
  { id: "delivered", label: "Delivered", short: "✓ DELIVERED", active: "bg-primary text-white border-primary/25", badge: "bg-primary/20 text-primary border-primary/25" },
];

const STAGE_IDS = new Set<string>(LOGISTICS_STAGES.map(s => s.id));

/** The entry's current step. Older entries without a step map from their delivered / not-delivered flag. */
export function getLogisticsStage(e: { logisticsStage?: string; deliveryStatus?: string } | null | undefined): LogisticsStage {
  if (e?.logisticsStage && STAGE_IDS.has(e.logisticsStage)) return e.logisticsStage as LogisticsStage;
  return e?.deliveryStatus === "delivered" ? "delivered" : "to_be_loaded";
}

export function stageDeliveryStatus(stage: LogisticsStage): "delivered" | "not_delivered" {
  return stage === "delivered" ? "delivered" : "not_delivered";
}

export function getStageInfo(stage: LogisticsStage) {
  return LOGISTICS_STAGES.find(s => s.id === stage) || LOGISTICS_STAGES[0];
}
