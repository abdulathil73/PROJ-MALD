import { useState, useEffect, useCallback, useRef } from "react";
import {
  Bot,
  CornerDownLeft,
  RefreshCw,
  Database as DbIcon,
  History,
  RotateCcw,
  Copy,
  Check,
  ShieldCheck,
  MessageSquarePlus,
} from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry } from "../types";

// ─── AI Executive Workspace (Role-Isolated CEO & MD Threads + Star-Free Executive Formatting) ───

type ExecutiveRole = "CEO" | "MD";

interface ChatMessage {
  id: string;
  role: "user" | "ai";
  callerRole: ExecutiveRole;
  text: string;
  timestamp: string;
}

interface AIHistoryItem {
  id: string;
  role: string;
  question: string;
  answer: string;
  processingTimeMs: number;
  groundednessScore: number | null;
  cacheHit: boolean;
  createdAt: string;
}

const ROLE_LABELS: Record<ExecutiveRole, { title: string; badge: string }> = {
  CEO: { title: "Chief Executive Officer", badge: "CEO Desk" },
  MD: { title: "Managing Director", badge: "MD Desk" },
};

const QUICK_PROMPTS_BY_ROLE: Record<ExecutiveRole, string[]> = {
  CEO: [
    "Summarize stock & valuation across all godowns",
    "Financial P&L, vouchers & BRS summary",
    "Customer details & overdue credit balances",
    "Employees, attendance & payroll summary",
    "Check duplicate records in database",
    "Expiring perishables & storage guidelines",
  ],
  MD: [
    "Summarize stock & valuation across all godowns",
    "Expiring perishables & storage guidelines",
    "Customer details & overdue credit balances",
    "Supplier shipments & import costing",
    "Employees, attendance & payroll summary",
    "Check duplicate records in database",
  ],
};

function formatNowTime(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function buildRoleGreeting(role: ExecutiveRole): ChatMessage {
  return {
    id: `greeting-${role}-${Date.now()}`,
    role: "ai",
    callerRole: role,
    text: "Hello sir, I'm your AI Executive. How may I assist you?",
    timestamp: formatNowTime(),
  };
}

/**
 * Removes `<DIRECTIVE>` blocks, internal source tags, markdown hashes, every `*` asterisk,
 * "Good day" openings, and CEO/MD role-title mentions from displayed AI answers & history previews.
 */
function sanitizeStarFreeText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/<DIRECTIVE>[\s\S]*?<\/DIRECTIVE>/g, "")
    .replace(/\*Verified Sources:[\s\S]*?\*/gi, "")
    .replace(/\[Source:[^\]]*\]/gi, "")
    .replace(/^\s*[\*\-]\s+/gm, "• ")
    .replace(/\*\*\*([^*]+)\*\*\*/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\*/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(
      /^\s*good\s+day\b[,!.\-—:\s]*(?:(?:sir|madam|chief\s+executive\s+officer|managing\s+director|ceo|md)\b[,!.\-—:\s]*)*/gim,
      ""
    )
    .replace(/\bgood\s+day\b[,!.\-—:\s]*/gi, "")
    .replace(/\(\s*(?:CEO|MD|Chief\s+Executive\s+Officer|Managing\s+Director)(?:\s+View|\s+Role|\s+Desk|\s+Briefing)?\s*\)/gi, "")
    .replace(/\bunder\s+the\s+(?:CEO|MD|Chief\s+Executive\s+Officer|Managing\s+Director)\s+role\s+policy\b/gi, "under your current access policy")
    .replace(/\bfor\s+(?:the\s+)?(?:CEO|MD|Chief\s+Executive\s+Officer|Managing\s+Director)\b/gi, "for you")
    .replace(/\bas\s+(?:the\s+)?(?:CEO|MD|Chief\s+Executive\s+Officer|Managing\s+Director)\b[,:\s]*/gi, "")
    .replace(/(?:,\s*|\s+)(?:Chief\s+Executive\s+Officer|Managing\s+Director)\b/gi, "")
    .replace(/\b(?:Chief\s+Executive\s+Officer|Managing\s+Director)\b[,!.\-—:\s]*/gi, "")
    .replace(/,\s*\b(?:CEO|MD)\b(?=[.!?,;:\-\s—]|$)/g, "")
    .replace(/\b(?:CEO|MD)\b(?:\s*(?:briefing|desk|view|role))?[,!:\-—]?\s*/g, "")
    .replace(/([A-Za-z0-9])\s+([.,!?;:])/g, "$1$2")
    .replace(/,\s*([.!?])/g, "$1")
    .replace(/^\s*[,.\-—:]+\s*/gm, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function renderLabelValueInline(line: string) {
  const clean = line.replace(/\*/g, "").trim();
  const colonIdx = clean.indexOf(":");
  if (colonIdx > 0 && colonIdx <= 44 && !/^https?$/i.test(clean.slice(0, colonIdx))) {
    const label = clean.slice(0, colonIdx).trim();
    const rest = clean.slice(colonIdx + 1).trim();
    if (rest.length > 0) {
      return (
        <>
          <span className="font-semibold text-foreground">{label}:</span>{" "}
          <span className="tabular-nums text-foreground/90">{rest}</span>
        </>
      );
    }
  }
  return <span className="tabular-nums">{clean}</span>;
}

/**
 * Renders AI Executive prose in a clean, structured, star-free executive layout
 * supporting section headings, `•` bullets, numbered items, `Label: Value` rows, and tables.
 */
function ExecutiveFormattedMessage({ text }: { text: string }) {
  const withoutDirectives = (text || "")
    .replace(/<DIRECTIVE>[\s\S]*?<\/DIRECTIVE>/g, "")
    .replace(/\*Verified Sources:[\s\S]*?\*/gi, "")
    .replace(/\[Source:[^\]]*\]/gi, "");

  const rawLines = withoutDirectives.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let idx = 0;

  while (idx < rawLines.length) {
    const line = rawLines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      idx++;
      continue;
    }

    // Parse pipe tables if present
    if (trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.split("|").length >= 4) {
      const tableLines: string[] = [];
      while (idx < rawLines.length && rawLines[idx].trim().startsWith("|")) {
        tableLines.push(rawLines[idx].trim());
        idx++;
      }
      const rows = tableLines
        .filter((tl) => !/^\|[\s\-:|]+\|$/.test(tl))
        .map((tl) =>
          tl
            .slice(1, -1)
            .split("|")
            .map((cell) => sanitizeStarFreeText(cell))
        );

      if (rows.length > 0) {
        const header = rows[0];
        const body = rows.slice(1);
        elements.push(
          <div key={`tbl-${idx}`} className="my-2 overflow-x-auto rounded-md border border-border bg-card">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-secondary/60 text-foreground border-b border-border">
                <tr>
                  {header.map((cell, ci) => (
                    <th key={ci} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              {body.length > 0 && (
                <tbody className="divide-y divide-border/60">
                  {body.map((row, ri) => (
                    <tr key={ri} className="hover:bg-secondary/20">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-2.5 py-1.5 tabular-nums text-foreground/90">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        );
        continue;
      }
    }

    // Markdown hash heading (`### Heading`) -> clean section title with zero `#` or `*`
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      const headingText = sanitizeStarFreeText(headingMatch[1]);
      elements.push(
        <div
          key={`hd-${idx}`}
          className="pt-1.5 pb-0.5 text-xs font-bold uppercase tracking-wider text-primary border-b border-border/50"
        >
          {headingText}
        </div>
      );
      idx++;
      continue;
    }

    // Group consecutive bullet lines (`• `, `* `, `- `)
    if (/^(?:[•\*\-])\s+/.test(trimmed)) {
      const bullets: string[] = [];
      while (idx < rawLines.length && /^(?:[•\*\-])\s+/.test(rawLines[idx].trim())) {
        const itemText = rawLines[idx].trim().replace(/^(?:[•\*\-])\s+/, "");
        bullets.push(sanitizeStarFreeText(itemText));
        idx++;
      }
      elements.push(
        <ul key={`ul-${idx}`} className="space-y-1.5 pl-0.5">
          {bullets.map((b, bi) => (
            <li key={bi} className="flex items-start gap-2 text-sm leading-relaxed">
              <span className="text-primary font-bold select-none mt-0.5">•</span>
              <span className="flex-1 min-w-0">{renderLabelValueInline(b)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Group consecutive numbered list lines (`1. ...`)
    if (/^\d+\.\s+/.test(trimmed)) {
      const numbered: { num: string; content: string }[] = [];
      while (idx < rawLines.length && /^\d+\.\s+/.test(rawLines[idx].trim())) {
        const m = rawLines[idx].trim().match(/^(\d+\.)\s+(.+)$/);
        if (m) {
          numbered.push({ num: m[1], content: sanitizeStarFreeText(m[2]) });
        }
        idx++;
      }
      elements.push(
        <ol key={`ol-${idx}`} className="space-y-1.5 pl-0.5">
          {numbered.map((item, ni) => (
            <li key={ni} className="flex items-start gap-2 text-sm leading-relaxed">
              <span className="text-primary font-semibold tabular-nums select-none min-w-[1.25rem]">
                {item.num}
              </span>
              <span className="flex-1 min-w-0">{renderLabelValueInline(item.content)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const cleanLine = sanitizeStarFreeText(trimmed);
    if (!cleanLine) {
      idx++;
      continue;
    }
    const nextTrimmed = idx + 1 < rawLines.length ? rawLines[idx + 1].trim() : "";
    const looksLikeDuplicateHeader = /^duplicate\s+records?\s+identified\s+in\s+database/i.test(cleanLine);
    const looksLikeSectionLead =
      cleanLine.endsWith(":") &&
      cleanLine.length <= 68 &&
      !/^(note|tip|warning|summary):/i.test(cleanLine) &&
      /^(?:[•\*\-]|\d+\.)\s+/.test(nextTrimmed);

    if (looksLikeDuplicateHeader) {
      elements.push(
        <p key={`dup-${idx}`} className="font-bold text-amber-700 dark:text-amber-400 pt-1.5 text-sm">
          {cleanLine}
        </p>
      );
    } else if (looksLikeSectionLead) {
      elements.push(
        <p key={`lead-${idx}`} className="font-semibold text-foreground pt-1 text-sm">
          {cleanLine}
        </p>
      );
    } else {
      elements.push(
        <p key={`p-${idx}`} className="text-sm leading-relaxed text-foreground/95">
          {renderLabelValueInline(cleanLine)}
        </p>
      );
    }
    idx++;
  }

  if (elements.length === 0) {
    return <p className="text-sm leading-relaxed">{sanitizeStarFreeText(text)}</p>;
  }

  return <div className="space-y-2">{elements}</div>;
}

function AIChartCard({
  chart,
}: {
  chart: { type: "bar" | "pie"; title: string; dataset: { label: string; value: number }[] };
}) {
  const { title, dataset, type } = chart;
  const colors = [
    "bg-primary border-primary text-primary",
    "bg-rose-600 border-rose-600 text-rose-700",
    "bg-amber-600 border-amber-600 text-amber-800",
    "bg-sky-700 border-sky-700 text-sky-800",
    "bg-slate-600 border-slate-600 text-slate-700",
    "bg-teal-700 border-teal-700 text-teal-800",
  ];
  const maxVal = Math.max(...dataset.map((d) => Math.abs(d.value)), 1);

  if (type === "pie") {
    return (
      <div className="mt-3 p-4 bg-card border border-border rounded-lg space-y-4 text-foreground font-sans max-w-md shadow-sm">
        <h4 className="text-xs font-semibold text-primary">{sanitizeStarFreeText(title)}</h4>
        <div className="space-y-3">
          {dataset.map((d, i) => {
            const pct = Math.min((Math.abs(d.value) / maxVal) * 100, 100);
            const colorClass = colors[i % colors.length];
            return (
              <div key={i} className="space-y-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-medium text-foreground">{sanitizeStarFreeText(d.label)}</span>
                  <span className="font-mono font-semibold text-foreground tabular-nums">
                    {d.value.toLocaleString()}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-secondary rounded-full overflow-hidden border border-border">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${colorClass.split(" ")[0]}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const barColors = ["bg-primary", "bg-amber-600", "bg-sky-700", "bg-slate-600", "bg-rose-600", "bg-teal-700"];

  return (
    <div className="mt-3 p-4 bg-card border border-border rounded-lg space-y-4 text-foreground font-sans max-w-md shadow-sm">
      <h4 className="text-xs font-semibold text-primary">{sanitizeStarFreeText(title)}</h4>
      <div className="flex items-end justify-around h-32 pt-4 border-b border-border px-2">
        {dataset.map((d, i) => {
          const heightPct = Math.min((Math.abs(d.value) / maxVal) * 80, 100);
          const barBg = barColors[i % barColors.length];
          return (
            <div key={i} className="flex flex-col items-center group relative w-12">
              <div className="absolute -top-7 scale-95 opacity-0 pointer-events-none group-hover:scale-100 group-hover:opacity-100 transition-[transform,opacity] duration-150 bg-foreground text-background text-[10px] tabular-nums py-0.5 px-1.5 rounded whitespace-nowrap z-20">
                {d.value.toLocaleString()}
              </div>
              <div
                className={`w-5 ${barBg} rounded-t transition-all duration-300`}
                style={{ height: `${heightPct}px`, minHeight: "4px" }}
              />
              <span className="text-[10px] text-muted-foreground mt-2 truncate w-full text-center tabular-nums">
                {sanitizeStarFreeText(d.label).slice(0, 6)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AIDraftInvoiceCard({
  invoice,
  onRefresh,
  activeCompanyId,
}: {
  invoice: any;
  onRefresh: () => void;
  activeCompanyId?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [posted, setPosted] = useState(false);

  const handlePost = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/entries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(activeCompanyId ? { "X-Company-Id": activeCompanyId } : {}),
        },
        body: JSON.stringify({
          productId: invoice.productId,
          godown: invoice.godown,
          quantity: invoice.quantity,
          pricePerUnit: invoice.pricePerUnit,
          type: invoice.type,
          partner: invoice.partner,
          date: new Date().toISOString().split("T")[0],
          note: "Generated via AI Executive Assistant",
          isCredit: false,
          expiryDate:
            invoice.type === "in"
              ? new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
              : undefined,
        }),
      });

      if (response.ok) {
        toast.success("Transaction posted successfully to the ledger!");
        setPosted(true);
        onRefresh();
      } else {
        const errData = await response.json();
        toast.error(`Posting failed: ${errData.error || "Server error"}`);
      }
    } catch (e: any) {
      toast.error(`Network error: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  const fmtMoney = (n: number) =>
    `MVR ${(typeof n === "number" && !isNaN(n) ? n : 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <div className="mt-2 p-4 bg-white border border-primary/25 rounded-lg shadow-sm text-gray-800 font-sans max-w-sm relative overflow-hidden">
      <div className={`absolute top-0 left-0 right-0 h-1 ${invoice.type === "in" ? "bg-primary" : "bg-rose-400"}`} />

      <div className="flex justify-between items-start mb-2">
        <div>
          <span
            className={`text-[9px] tabular-nums px-2 py-0.5 rounded-full font-semibold ${
              invoice.type === "in" ? "bg-primary/10 text-primary" : "bg-rose-100 text-rose-800"
            }`}
          >
            {invoice.type === "in" ? "Purchase Voucher Draft" : "Sales Invoice Draft"}
          </span>
        </div>
        <span className="text-[9px] text-gray-400 tabular-nums">EXECUTIVE DRAFT</span>
      </div>

      <div className="space-y-1.5 text-[11px] border-y border-gray-100 py-2.5 mb-3">
        <div className="flex justify-between">
          <span className="text-gray-400">Product</span>
          <span className="font-semibold text-gray-800">{invoice.productName}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-gray-400">Trading Partner</span>
          <span className="font-semibold text-gray-800">{invoice.partner}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-gray-400">Quantity</span>
          <span className="font-mono font-bold text-gray-800">{invoice.quantity} units</span>
        </div>
        <div className="flex justify-between">
          <span className="text-gray-400">Rate</span>
          <span className="font-mono text-gray-800">{fmtMoney(invoice.pricePerUnit)}</span>
        </div>
        <div className="flex justify-between border-t border-dashed border-gray-100 pt-1.5 text-xs">
          <span className="font-bold text-primary">Total Net Amount</span>
          <span className="font-mono font-extrabold text-primary">
            {fmtMoney(invoice.quantity * invoice.pricePerUnit)}
          </span>
        </div>
        <div className="flex justify-between text-[9px]">
          <span className="text-gray-400">Target Warehouse</span>
          <span className="font-mono px-1 py-0.2 bg-gray-100 border rounded text-gray-700 font-bold">
            Godown {invoice.godown}
          </span>
        </div>
      </div>

      {posted ? (
        <div className="w-full py-1.5 bg-primary/10 text-primary text-center rounded-lg text-[10px] font-semibold border border-primary/25 flex items-center justify-center gap-1">
          ✓ DRAFT SUCCESSFULLY POSTED TO LEDGER
        </div>
      ) : (
        <button
          onClick={handlePost}
          disabled={loading}
          className="w-full py-2 bg-primary hover:bg-primary/90 text-white text-[10px] font-bold rounded-lg shadow-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          {loading ? (
            <>
              <RefreshCw size={11} className="animate-spin" />
              Posting to Ledger...
            </>
          ) : (
            "Confirm & Post Invoice"
          )}
        </button>
      )}
    </div>
  );
}

function formatHistoryTime(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function AIHistoryPanel({
  activeRole,
  history,
  loading,
  resetting,
  onResetRoleHistory,
  onSelectPrompt,
}: {
  activeRole: ExecutiveRole;
  history: AIHistoryItem[];
  loading: boolean;
  resetting: boolean;
  onResetRoleHistory: (role: ExecutiveRole) => void;
  onSelectPrompt: (question: string) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const otherRole: ExecutiveRole = activeRole === "CEO" ? "MD" : "CEO";
  const safeHistory = Array.isArray(history)
    ? history.filter((h) => String(h.role || "").toUpperCase() === activeRole)
    : [];

  useEffect(() => {
    setConfirmingReset(false);
    setExpandedId(null);
  }, [activeRole]);

  return (
    <div className="space-y-3 font-sans text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold ${
              activeRole === "MD" ? "bg-sky-500/15 text-sky-700" : "bg-primary/15 text-primary"
            }`}
          >
            {activeRole} History
          </span>
          <span className="text-[10px] tabular-nums text-muted-foreground">
            ({safeHistory.length})
          </span>
        </div>

        {!confirmingReset ? (
          <button
            type="button"
            onClick={() => setConfirmingReset(true)}
            disabled={resetting || safeHistory.length === 0}
            title={`Clear only ${activeRole} AI history (${otherRole} history is preserved)`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-200 text-rose-600 text-[10px] tabular-nums font-bold hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <RotateCcw size={10} className={resetting ? "animate-spin" : ""} />
            Reset {activeRole}
          </button>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={resetting}
              onClick={() => {
                setConfirmingReset(false);
                onResetRoleHistory(activeRole);
              }}
              className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold hover:bg-rose-700 disabled:opacity-50 transition-colors cursor-pointer"
            >
              Clear {activeRole} Only
            </button>
            <button
              type="button"
              disabled={resetting}
              onClick={() => setConfirmingReset(false)}
              className="px-1.5 py-0.5 rounded border border-border text-muted-foreground text-[10px] font-semibold hover:bg-secondary transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {confirmingReset && (
        <div className="p-2.5 rounded-lg bg-rose-50/80 border border-rose-200 text-[11px] text-rose-800 leading-snug">
          This clears saved <span className="font-bold">{activeRole}</span> history only.{" "}
          <span className="font-semibold">{otherRole}</span> AI history will remain untouched.
        </div>
      )}

      {loading && safeHistory.length === 0 ? (
        <div className="p-3 text-muted-foreground italic">Loading {activeRole} history...</div>
      ) : safeHistory.length === 0 ? (
        <div className="flex flex-col justify-center items-center text-center text-muted-foreground py-12 px-3">
          <History size={22} className="mb-2 opacity-50" />
          <p className="text-xs font-medium text-foreground/80">No saved {activeRole} briefings yet</p>
          <p className="text-[11px] mt-1">
            Questions asked while in {activeRole} mode are stored separately from {otherRole} history.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {safeHistory.map((h) => {
            const expanded = expandedId === h.id;
            const cleanAnswer = sanitizeStarFreeText(h.answer);
            return (
              <div
                key={h.id}
                className="w-full text-left p-2.5 bg-secondary/10 border border-border/60 rounded-lg hover:bg-secondary/20 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : h.id)}
                  className="w-full text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded ${
                        activeRole === "MD" ? "bg-sky-500/10 text-sky-700" : "bg-primary/10 text-primary"
                      }`}
                    >
                      {activeRole}
                    </span>
                    <span className="text-[9px] tabular-nums text-muted-foreground">
                      {formatHistoryTime(h.createdAt)}
                    </span>
                  </div>
                  <p className="font-semibold text-foreground leading-snug">{h.question}</p>
                  <p
                    className={`mt-1 text-[11px] text-muted-foreground leading-relaxed whitespace-pre-line ${
                      expanded ? "" : "line-clamp-3"
                    }`}
                  >
                    {cleanAnswer}
                  </p>
                </button>
                {expanded && (
                  <div className="mt-2 pt-2 border-t border-border/50 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onSelectPrompt(h.question)}
                      className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Ask again in {activeRole} chat →
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AIPage({
  onRefresh,
  setPage,
  activeCompanyId,
}: {
  products: Product[];
  entries: StockEntry[];
  onRefresh: () => void;
  setPage?: (page: string) => void;
  activeCompanyId?: string;
}) {
  const [callerRole, setCallerRole] = useState<ExecutiveRole>("CEO");
  const [messagesByRole, setMessagesByRole] = useState<Record<ExecutiveRole, ChatMessage[]>>(() => ({
    CEO: [buildRoleGreeting("CEO")],
    MD: [buildRoleGreeting("MD")],
  }));
  const [inputByRole, setInputByRole] = useState<Record<ExecutiveRole, string>>({
    CEO: "",
    MD: "",
  });
  const [telemetryByRole, setTelemetryByRole] = useState<Record<ExecutiveRole, any>>({
    CEO: null,
    MD: null,
  });
  const [historyByRole, setHistoryByRole] = useState<Record<ExecutiveRole, AIHistoryItem[]>>({
    CEO: [],
    MD: [],
  });

  const [loadingRole, setLoadingRole] = useState<ExecutiveRole | null>(null);
  const [streamingStartedRole, setStreamingStartedRole] = useState<ExecutiveRole | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"history" | "telemetry">("history");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyResetting, setHistoryResetting] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const prevCompanyRef = useRef<string | undefined>(activeCompanyId);

  const messages = messagesByRole[callerRole];
  const input = inputByRole[callerRole];
  const telemetry = telemetryByRole[callerRole];
  const activeHistory = historyByRole[callerRole];
  const isCurrentRoleLoading = loadingRole === callerRole;
  const isAnyLoading = loadingRole !== null;

  const buildCompanyHeaders = useCallback(
    (role: ExecutiveRole): Record<string, string> => ({
      "X-AI-Role": role,
      ...(activeCompanyId ? { "X-Company-Id": activeCompanyId } : {}),
    }),
    [activeCompanyId]
  );

  const loadHistoryForRole = useCallback(
    async (role: ExecutiveRole) => {
      setHistoryLoading(true);
      try {
        const res = await fetch(`/api/ai/history?role=${encodeURIComponent(role)}&limit=100`, {
          headers: buildCompanyHeaders(role),
        });
        if (res.ok) {
          const data = await res.json().catch(() => []);
          const list: AIHistoryItem[] = Array.isArray(data)
            ? data
            : Array.isArray(data?.items)
            ? data.items
            : Array.isArray(data?.history)
            ? data.history
            : [];
          const roleScoped = list.filter((item) => String(item.role || "").toUpperCase() === role);
          setHistoryByRole((prev) => ({ ...prev, [role]: roleScoped }));
        }
      } catch (e) {
        console.error(`Failed to load ${role} AI history:`, e);
      } finally {
        setHistoryLoading(false);
      }
    },
    [buildCompanyHeaders]
  );

  useEffect(() => {
    if (prevCompanyRef.current !== activeCompanyId) {
      prevCompanyRef.current = activeCompanyId;
      setMessagesByRole({
        CEO: [buildRoleGreeting("CEO")],
        MD: [buildRoleGreeting("MD")],
      });
      setTelemetryByRole({ CEO: null, MD: null });
      setHistoryByRole({ CEO: [], MD: [] });
    }
    loadHistoryForRole(callerRole);
  }, [callerRole, activeCompanyId, loadHistoryForRole]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, isCurrentRoleLoading]);

  async function resetRoleHistory(targetRole: ExecutiveRole) {
    const otherRole: ExecutiveRole = targetRole === "CEO" ? "MD" : "CEO";
    setHistoryResetting(true);
    try {
      const res = await fetch(`/api/ai/history?role=${encodeURIComponent(targetRole)}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...buildCompanyHeaders(targetRole),
        },
        body: JSON.stringify({ role: targetRole }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "Server error");
      }
      setHistoryByRole((prev) => ({ ...prev, [targetRole]: [] }));
      setMessagesByRole((prev) => ({ ...prev, [targetRole]: [buildRoleGreeting(targetRole)] }));
      setTelemetryByRole((prev) => ({ ...prev, [targetRole]: null }));
      toast.success(`${targetRole} AI history cleared (${otherRole} history preserved).`);
    } catch (e: any) {
      toast.error(`Could not clear ${targetRole} AI history: ${e.message}`);
    } finally {
      setHistoryResetting(false);
    }
  }

  function startFreshSessionForCurrentRole() {
    setMessagesByRole((prev) => ({
      ...prev,
      [callerRole]: [buildRoleGreeting(callerRole)],
    }));
    setTelemetryByRole((prev) => ({ ...prev, [callerRole]: null }));
    toast.success(`Started a fresh ${callerRole} conversation desk.`);
  }

  async function copyAnswer(msgId: string, rawText: string) {
    try {
      await navigator.clipboard.writeText(sanitizeStarFreeText(rawText));
      setCopiedMsgId(msgId);
      setTimeout(() => {
        setCopiedMsgId((curr) => (curr === msgId ? null : curr));
      }, 1800);
    } catch {
      toast.error("Could not copy text to clipboard");
    }
  }

  async function send(q?: string) {
    const requestRole = callerRole;
    const text = (q ?? inputByRole[requestRole]).trim();
    if (!text) {
      inputRef.current?.focus();
      return;
    }
    if (isAnyLoading) return;

    setInputByRole((prev) => ({ ...prev, [requestRole]: "" }));
    setLoadingRole(requestRole);
    setStreamingStartedRole(null);

    const roleMessages = messagesByRole[requestRole];
    const priorHistory = roleMessages
      .filter((m, idx) => !(idx === 0 && m.role === "ai"))
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: ChatMessage = {
      id: `user-${requestRole}-${Date.now()}`,
      role: "user",
      callerRole: requestRole,
      text,
      timestamp: formatNowTime(),
    };

    setMessagesByRole((prev) => ({
      ...prev,
      [requestRole]: [...prev[requestRole], userMsg],
    }));

    const aiMsgId = `ai-${requestRole}-${Date.now() + 1}`;

    try {
      const response = await fetch("/api/ai/query/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildCompanyHeaders(requestRole),
        },
        body: JSON.stringify({ question: text, role: requestRole, history: priorHistory }),
      });

      if (!response.ok) {
        let errDetail = "AI Executive service is temporarily unavailable";
        try {
          const errJson = await response.json();
          if (errJson?.error) errDetail = errJson.error;
        } catch {}
        throw new Error(errDetail);
      }

      if (!response.body) {
        throw new Error("ReadableStream is not supported by this server");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let aiBubbleCreated = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith("data: ")) {
            const jsonStr = trimmed.slice(6).trim();
            if (!jsonStr) continue;
            try {
              const payload = JSON.parse(jsonStr);
              if (payload.type === "telemetry") {
                setTelemetryByRole((prev) => ({ ...prev, [requestRole]: payload.data }));
              } else if (payload.type === "chunk" && payload.data) {
                if (!aiBubbleCreated) {
                  aiBubbleCreated = true;
                  setStreamingStartedRole(requestRole);
                  setMessagesByRole((prev) => ({
                    ...prev,
                    [requestRole]: [
                      ...prev[requestRole],
                      {
                        id: aiMsgId,
                        role: "ai",
                        callerRole: requestRole,
                        text: payload.data,
                        timestamp: formatNowTime(),
                      },
                    ],
                  }));
                } else {
                  setMessagesByRole((prev) => {
                    const list = [...prev[requestRole]];
                    const last = list[list.length - 1];
                    if (last && last.id === aiMsgId) {
                      list[list.length - 1] = { ...last, text: last.text + payload.data };
                    }
                    return { ...prev, [requestRole]: list };
                  });
                }
              } else if (payload.type === "error") {
                toast.error(`AI Executive Notice: ${payload.data}`);
              }
            } catch (err) {
              console.error("Error parsing stream line:", err);
            }
          }
        }
      }
    } catch (e: any) {
      setMessagesByRole((prev) => ({
        ...prev,
        [requestRole]: [
          ...prev[requestRole],
          {
            id: aiMsgId,
            role: "ai",
            callerRole: requestRole,
            text: `My apologies—I could not complete that request right now (${e.message}). Please try again in a moment.`,
            timestamp: formatNowTime(),
          },
        ],
      }));
    } finally {
      setLoadingRole(null);
      setStreamingStartedRole(null);
      loadHistoryForRole(requestRole);
    }
  }

  return (
    <div className="space-y-5 flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm shrink-0 mt-0.5">
            <Bot size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-3xl font-semibold text-foreground font-serif">AI Executive</h1>
              <span
                className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                  callerRole === "MD"
                    ? "bg-sky-500/10 text-sky-700 border-sky-500/25"
                    : "bg-primary/10 text-primary border-primary/25"
                }`}
              >
                {ROLE_LABELS[callerRole].badge}
              </span>
            </div>
            <p className="text-muted-foreground text-sm mt-0.5">
              Dedicated executive briefing desk for {ROLE_LABELS[callerRole].title} — stocks, godowns, accounts &amp; financials
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={startFreshSessionForCurrentRole}
            disabled={isAnyLoading || messages.length <= 1}
            title={`Start a fresh live chat view for ${callerRole} (keeps archived history)`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/40 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm cursor-pointer"
          >
            <MessageSquarePlus size={14} />
            <span>New {callerRole} Chat</span>
          </button>

          <div className="flex items-center gap-1.5 bg-card border border-border rounded-lg px-2.5 py-1.5 shadow-sm">
            <span className="text-[10px] tabular-nums uppercase text-muted-foreground font-bold pr-1">
              Role:
            </span>
            {(["CEO", "MD"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setCallerRole(r)}
                className={`px-2.5 py-1 rounded text-[11px] tabular-nums font-bold transition-colors cursor-pointer ${
                  callerRole === r
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-secondary"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {QUICK_PROMPTS_BY_ROLE[callerRole].map((p) => (
          <button
            key={p}
            type="button"
            disabled={isAnyLoading}
            onClick={() => send(p)}
            className="px-3 py-1.5 rounded-full text-xs tabular-nums bg-card text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary disabled:opacity-50 transition-all border border-border shadow-sm cursor-pointer"
          >
            {p}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 flex-1 min-h-[480px]">
        <div
          className="lg:col-span-3 bg-card rounded-lg border border-border flex flex-col overflow-hidden shadow-sm h-full"
          style={{ minHeight: 460 }}
        >
          <div className="px-4 py-2.5 border-b border-border/70 bg-secondary/25 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <ShieldCheck size={14} className="text-primary" />
              <span>
                Active Workspace:{" "}
                <strong className="text-foreground">{ROLE_LABELS[callerRole].title}</strong> ({callerRole} thread isolated)
              </span>
            </div>
            <span className="text-[10px] tabular-nums text-muted-foreground">
              Press Enter ↵ to ask
            </span>
          </div>

          <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-5 space-y-4 max-h-[430px]">
            {messages.map((m) => {
              const directiveMatch = m.text.match(/<DIRECTIVE>([\s\S]*?)<\/DIRECTIVE>/);
              const userText = m.text.replace(/<DIRECTIVE>[\s\S]*?<\/DIRECTIVE>/g, "").trim();

              let directive: any = null;
              try {
                if (directiveMatch && directiveMatch[1]) {
                  directive = JSON.parse(directiveMatch[1].trim());
                }
              } catch (e) {
                console.error("Failed to parse directive:", e);
              }

              const isCopied = copiedMsgId === m.id;

              return (
                <div
                  key={m.id}
                  className={`flex flex-col space-y-2 ${m.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div className={`flex gap-3 w-full ${m.role === "user" ? "flex-row-reverse" : ""}`}>
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 shadow-xs ${
                        m.role === "ai"
                          ? "bg-primary text-primary-foreground"
                          : "bg-accent text-accent-foreground border border-border"
                      }`}
                      title={m.role === "ai" ? "AI Executive" : `${m.callerRole} Inquiry`}
                    >
                      {m.role === "ai" ? (
                        <Bot size={16} />
                      ) : (
                        <span className="text-[10px] tabular-nums font-bold">{m.callerRole}</span>
                      )}
                    </div>

                    <div
                      className={`max-w-[82%] px-4 py-3 rounded-lg shadow-sm border group ${
                        m.role === "ai"
                          ? "bg-secondary/35 text-foreground border-border animate-in fade-in duration-300"
                          : "bg-primary text-primary-foreground border-primary text-sm leading-relaxed whitespace-pre-line"
                      }`}
                    >
                      {m.role === "ai" ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-3 pb-1 border-b border-border/50 text-[10px] text-muted-foreground">
                            <span className="font-semibold text-primary">
                              AI Executive
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="tabular-nums">{m.timestamp}</span>
                              <button
                                type="button"
                                onClick={() => copyAnswer(m.id, m.text)}
                                title="Copy briefing"
                                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              >
                                {isCopied ? (
                                  <>
                                    <Check size={11} className="text-primary" />
                                    <span className="text-primary font-medium">Copied</span>
                                  </>
                                ) : (
                                  <Copy size={11} />
                                )}
                              </button>
                            </div>
                          </div>
                          <ExecutiveFormattedMessage text={m.text} />
                        </div>
                      ) : (
                        userText
                      )}
                    </div>
                  </div>

                  {directive && (
                    <div className="pl-11 w-full animate-in slide-in-from-bottom-2 duration-300">
                      {directive.action === "draft_invoice" && (
                        <AIDraftInvoiceCard
                          invoice={directive.invoice}
                          onRefresh={onRefresh}
                          activeCompanyId={activeCompanyId}
                        />
                      )}
                      {directive.action === "render_chart" && <AIChartCard chart={directive.chart} />}
                      {directive.action === "navigate" && (
                        <div className="p-3.5 bg-secondary/50 border border-border rounded-lg flex items-center justify-between gap-3 max-w-md">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-foreground">
                              {sanitizeStarFreeText(directive.label || `Linked Module: ${directive.page}`)}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Jump directly to this workspace view
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPage && setPage(directive.page)}
                            className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-95 transition-opacity flex items-center gap-1.5 shrink-0 cursor-pointer"
                          >
                            <span>Open Module</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {isCurrentRoleLoading && streamingStartedRole !== callerRole && (
              <div className="flex gap-3 items-start">
                <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center animate-pulse shrink-0">
                  <Bot size={16} />
                </div>
                <div className="px-4 py-3 rounded-lg text-sm bg-secondary/35 text-muted-foreground border border-border flex items-center gap-2">
                  <RefreshCw size={13} className="animate-spin text-primary" />
                  <span>Thinking....</span>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-border p-3 sm:p-4 flex items-center gap-2 sm:gap-3 bg-secondary/5 min-w-0">
            <input
              ref={inputRef}
              value={input}
              onChange={(e) =>
                setInputByRole((prev) => ({
                  ...prev,
                  [callerRole]: e.target.value,
                }))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={`Ask AI Executive as ${callerRole} about stocks, godowns, accounts, financials, or staff...`}
              enterKeyHint="send"
              className="flex-1 min-w-0 px-3 sm:px-4 py-2.5 rounded-lg border border-border bg-input-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              onClick={() => send()}
              disabled={isAnyLoading}
              title="Submit inquiry (Enter)"
              className="px-3.5 sm:px-4 py-2.5 min-h-[42px] rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-60 transition-opacity flex items-center gap-1.5 sm:gap-2 shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
            >
              {isCurrentRoleLoading ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  <span>Asking...</span>
                </>
              ) : (
                <>
                  <span>Ask</span>
                  <CornerDownLeft size={15} strokeWidth={2.2} />
                </>
              )}
            </button>
          </div>
        </div>

        <div
          className="lg:col-span-2 bg-card rounded-lg border border-border flex flex-col overflow-hidden shadow-sm h-full"
          style={{ minHeight: 460 }}
        >
          <div className="bg-secondary/50 border-b border-border flex items-center">
            <button
              type="button"
              onClick={() => setSidebarTab("history")}
              className={`flex-1 py-3 text-xs tabular-nums font-bold border-b-2 text-center transition-colors cursor-pointer ${
                sidebarTab === "history"
                  ? "border-primary text-foreground bg-card"
                  : "border-transparent text-muted-foreground hover:bg-secondary/20"
              }`}
            >
              {callerRole} AI History
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("telemetry")}
              className={`flex-1 py-3 text-xs tabular-nums font-bold border-b-2 text-center transition-colors cursor-pointer ${
                sidebarTab === "telemetry"
                  ? "border-primary text-foreground bg-card"
                  : "border-transparent text-muted-foreground hover:bg-secondary/20"
              }`}
            >
              Verification
            </button>
          </div>

          <div className="flex-1 p-4 overflow-y-auto space-y-4 max-h-[470px]">
            {sidebarTab === "history" ? (
              <AIHistoryPanel
                activeRole={callerRole}
                history={activeHistory}
                loading={historyLoading}
                resetting={historyResetting}
                onResetRoleHistory={resetRoleHistory}
                onSelectPrompt={(q) => send(q)}
              />
            ) : telemetry ? (
              <div className="space-y-4 font-sans text-xs">
                <div className="grid grid-cols-2 gap-3 p-3 bg-secondary/25 border rounded-lg">
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase tabular-nums">
                      Assistant
                    </span>
                    <span className="font-semibold text-foreground">AI Executive</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase tabular-nums">
                      Access Clearance
                    </span>
                    <span className="font-semibold text-primary uppercase">
                      {telemetry.role || callerRole}
                    </span>
                  </div>
                </div>

                {telemetry.governance && (
                  <div className="grid grid-cols-2 gap-2 p-3 bg-primary/10 border border-primary/25 rounded-lg text-xs">
                    <div>
                      <span className="text-muted-foreground block text-[9px] uppercase tabular-nums">
                        Governance
                      </span>
                      <span className="font-bold uppercase">
                        {telemetry.governance.policyDecision === "allowed" ? "Approved" : "Protected"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[9px] uppercase tabular-nums">
                        Response Time
                      </span>
                      <span className="font-bold tabular-nums">{telemetry.processingTimeMs} ms</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="h-full flex flex-col justify-center items-center text-center text-muted-foreground py-12">
                <DbIcon size={24} className="mb-2 opacity-50" />
                <p className="text-xs">
                  Ask AI Executive a question as {callerRole} to view live verification details.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AIPage;
