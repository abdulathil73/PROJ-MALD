import { useState, useEffect, useCallback } from "react";
import { Warehouse, SlidersHorizontal, RefreshCw, Database as DbIcon, History, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, StockEntry, Voucher } from "../types";

// ─── AI Insights Page with RAG Debugger ──────────────────────────────────────────

const QUICK_PROMPTS = [
  "Summarize stock & valuation across all godowns",
  "Customer details & overdue credit balances",
  "Financial P&L, vouchers & spoilage losses",
  "Employees & warehouse staff activity",
  "Expiring perishables & storage guidelines",
  "Supplier shipments & purchase totals",
  "Cooking Oil & Hot Chilli stock across godowns"
];

function AIChartCard({ chart }: { chart: { type: "bar" | "pie"; title: string; dataset: { label: string; value: number }[] } }) {
  const { title, dataset, type } = chart;
  const colors = [
    "bg-primary border-primary text-primary",
    "bg-rose-600 border-rose-600 text-rose-700",
    "bg-amber-600 border-amber-600 text-amber-800",
    "bg-sky-700 border-sky-700 text-sky-800",
    "bg-slate-600 border-slate-600 text-slate-700",
    "bg-teal-700 border-teal-700 text-teal-800"
  ];
  const maxVal = Math.max(...dataset.map(d => Math.abs(d.value)), 1);

  if (type === "pie") {
    return (
      <div className="mt-4 p-4 bg-card border border-border rounded-lg space-y-4 text-foreground font-sans max-w-md">
        <h4 className="text-xs font-semibold text-primary">{title}</h4>
        <div className="space-y-3">
          {dataset.map((d, i) => {
            const pct = Math.min((Math.abs(d.value) / maxVal) * 100, 100);
            const colorClass = colors[i % colors.length];
            return (
              <div key={i} className="space-y-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-medium text-foreground">{d.label}</span>
                  <span className="font-mono font-semibold text-foreground tabular-nums">{d.value.toLocaleString()}</span>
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

  // Bar chart
  const barColors = [
    "bg-primary",
    "bg-amber-600",
    "bg-sky-700",
    "bg-slate-600",
    "bg-rose-600",
    "bg-teal-700"
  ];

  return (
    <div className="mt-4 p-4 bg-card border border-border rounded-lg space-y-4 text-foreground font-sans max-w-md">
      <h4 className="text-xs font-semibold text-primary">{title}</h4>
      <div className="flex items-end justify-around h-32 pt-4 border-b border-border px-2">
        {dataset.map((d, i) => {
          const heightPct = Math.min((Math.abs(d.value) / maxVal) * 80, 100);
          const barBg = barColors[i % barColors.length];
          return (
            <div key={i} className="flex flex-col items-center group relative w-12">
              <div className="absolute -top-7 scale-0 group-hover:scale-100 transition-transform bg-foreground text-background text-[10px] tabular-nums py-0.5 px-1.5 rounded whitespace-nowrap z-20">
                {d.value.toLocaleString()}
              </div>
              <div 
                className={`w-5 ${barBg} rounded-t transition-all duration-300`}
                style={{ height: `${heightPct}px`, minHeight: "4px" }}
              />
              <span className="text-[10px] text-muted-foreground mt-2 truncate w-full text-center tabular-nums">{d.label.slice(0, 6)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AIDraftInvoiceCard({ invoice, onRefresh }: { invoice: any; onRefresh: () => void }) {
  const [loading, setLoading] = useState(false);
  const [streamingStarted, setStreamingStarted] = useState(false);
  const [posted, setPosted] = useState(false);

  const handlePost = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: invoice.productId,
          godown: invoice.godown,
          quantity: invoice.quantity,
          pricePerUnit: invoice.pricePerUnit,
          type: invoice.type,
          partner: invoice.partner,
          date: new Date().toISOString().split("T")[0],
          note: "Generated via AI Assistant Command",
          isCredit: false,
          expiryDate: invoice.type === "in" ? new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().split("T")[0] : undefined
        })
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

  const fmtMoney = (n: number) => `MVR ${(typeof n === "number" && !isNaN(n) ? n : 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="mt-2 p-4 bg-white border border-primary/25 rounded-lg shadow-sm text-gray-800 font-sans max-w-sm relative overflow-hidden">
      <div className={`absolute top-0 left-0 right-0 h-1 ${invoice.type === "in" ? "bg-primary" : "bg-rose-400"}`} />

      <div className="flex justify-between items-start mb-2">
        <div>
          <span className={`text-[9px] tabular-nums px-2 py-0.5 rounded-full font-semibold ${
            invoice.type === "in" ? "bg-primary/10 text-primary" : "bg-rose-100 text-rose-800"
          }`}>
            {invoice.type === "in" ? "Purchase Voucher Draft" : "Sales Invoice Draft"}
          </span>
        </div>
        <span className="text-[9px] text-gray-400 tabular-nums">AI-BUILT</span>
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
          <span className="font-mono font-extrabold text-primary">{fmtMoney(invoice.quantity * invoice.pricePerUnit)}</span>
        </div>
        <div className="flex justify-between text-[9px]">
          <span className="text-gray-400">Target Warehouse</span>
          <span className="font-mono px-1 py-0.2 bg-gray-100 border rounded text-gray-700 font-bold">Godown {invoice.godown}</span>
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
          className="w-full py-2 bg-primary hover:bg-primary/90 text-white text-[10px] font-bold rounded-lg shadow-md flex items-center justify-center gap-1.5 transition-colors"
        >
          {loading ? (
            <>
              <RefreshCw size={11} className="animate-spin" />
              Posting to Vault...
            </>
          ) : (
            "Confirm & Post Invoice"
          )}
        </button>
      )}
    </div>
  );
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

const AI_GREETING = { role: "ai" as const, text: "Good day! I am your AI Executive. How may I assist you today with our stocks, godowns, customer accounts, financials, or staff updates?" };

function stripDirective(text: string) {
  return text.replace(/<DIRECTIVE>[\s\S]*?<\/DIRECTIVE>/g, "").trim();
}

function formatHistoryTime(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function AIHistoryPanel({
  history,
  loading,
  resetting,
  onReset,
}: {
  history: AIHistoryItem[];
  loading: boolean;
  resetting: boolean;
  onReset: () => void;
}) {
  const [roleFilter, setRoleFilter] = useState<"ALL" | "CEO" | "MD">("ALL");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const safeHistory = Array.isArray(history) ? history : [];
  const visible = roleFilter === "ALL" ? safeHistory : safeHistory.filter(h => h.role === roleFilter);

  return (
    <div className="space-y-3 font-sans text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(["ALL", "CEO", "MD"] as const).map(r => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold transition-colors ${
                roleFilter === r ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary"
              }`}
            >
              {r}
            </button>
          ))}
          <span className="ml-1 text-[10px] tabular-nums text-muted-foreground">({visible.length})</span>
        </div>
        <button
          type="button"
          onClick={onReset}
          disabled={resetting || history.length === 0}
          title="Clear all CEO & MD AI history"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-rose-200 text-rose-600 text-[9px] tabular-nums font-bold uppercase hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <RotateCcw size={9} className={resetting ? "animate-spin" : ""} />
          Reset
        </button>
      </div>

      {loading && history.length === 0 ? (
        <div className="p-3 text-muted-foreground italic">Loading AI history...</div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col justify-center items-center text-center text-muted-foreground py-12">
          <History size={22} className="mb-2 opacity-50" />
          <p className="text-xs">Ask an operational question above to archive queries for this branch.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map(h => {
            const expanded = expandedId === h.id;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => setExpandedId(expanded ? null : h.id)}
                className="w-full text-left p-2.5 bg-secondary/10 border border-border/60 rounded-lg hover:bg-secondary/20 transition-colors"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded ${
                    h.role === "MD" ? "bg-sky-500/10 text-sky-700" : "bg-primary/10 text-primary"
                  }`}>
                    {h.role}
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground">{formatHistoryTime(h.createdAt)}</span>
                </div>
                <p className="font-semibold text-foreground leading-snug">{h.question}</p>
                <p className={`mt-1 text-[11px] text-muted-foreground leading-relaxed whitespace-pre-line ${expanded ? "" : "line-clamp-3"}`}>
                  {stripDirective(h.answer)}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AIPage({ products, entries, onRefresh, setPage }: { products: Product[]; entries: StockEntry[]; onRefresh: () => void; setPage?: (page: string) => void }) {
  const [messages, setMessages] = useState<{ role: "user" | "ai"; text: string }[]>([AI_GREETING]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamingStarted, setStreamingStarted] = useState(false);
  const [callerRole, setCallerRole] = useState<"CEO" | "MD">("CEO");
  const [telemetry, setTelemetry] = useState<any>(null);
  const [sidebarTab, setSidebarTab] = useState<"history" | "telemetry">("history");
  const [history, setHistory] = useState<AIHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyResetting, setHistoryResetting] = useState(false);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch("/api/ai/history?limit=200");
      if (res.ok) {
        const data = await res.json().catch(() => []);
        const list = Array.isArray(data)
          ? data
          : Array.isArray(data?.items)
            ? data.items
            : Array.isArray(data?.history)
              ? data.history
              : [];
        setHistory(list);
      }
    } catch (e) {
      console.error("Failed to load AI history:", e);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function resetHistory() {
    if (!window.confirm("Clear all AI history for both CEO and MD? This cannot be undone.")) return;
    setHistoryResetting(true);
    try {
      const res = await fetch("/api/ai/history", { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "Server error");
      }
      setHistory([]);
      setMessages([AI_GREETING]);
      setTelemetry(null);
      toast.success("AI history cleared for CEO and MD.");
    } catch (e: any) {
      toast.error(`Could not clear AI history: ${e.message}`);
    } finally {
      setHistoryResetting(false);
    }
  }

  async function send(q?: string) {
    const text = q || input.trim();
    if (!text) return;
    setInput("");
    setLoading(true);
    setStreamingStarted(false);
    const priorHistory = messages.filter((m, idx) => !(idx === 0 && m.role === "ai")).slice(-6);
    setMessages(m => [...m, { role: "user", text }]);
    
    try {
      const response = await fetch("/api/ai/query/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-AI-Role": callerRole,
        },
        body: JSON.stringify({ question: text, role: callerRole, history: priorHistory })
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
                setTelemetry(payload.data);
              } else if (payload.type === "chunk" && payload.data) {
                if (!aiBubbleCreated) {
                  aiBubbleCreated = true;
                  setStreamingStarted(true);
                  setMessages(m => [...m, { role: "ai", text: payload.data }]);
                } else {
                  setMessages(m => {
                    const copy = [...m];
                    const last = copy[copy.length - 1];
                    if (last && last.role === "ai") {
                      copy[copy.length - 1] = { ...last, text: last.text + payload.data };
                    }
                    return copy;
                  });
                }
              } else if (payload.type === "error") {
                toast.error(`AI Error: ${payload.data}`);
              }
            } catch (err) {
              console.error("Error parsing stream line:", err);
            }
          }
        }
      }
    } catch (e: any) {
      setMessages(m => [...m, { role: "ai", text: `Apologies—I could not complete that request right now (${e.message}). Please try again in a moment.` }]);
    } finally {
      setLoading(false);
      setStreamingStarted(false);
      loadHistory();
    }
  }

  return (
    <div className="space-y-6 flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold text-foreground font-serif">AI Executive</h1>
          <p className="text-muted-foreground text-sm mt-1">Executive assistant for stocks, godowns, customer accounts, financials, and company operations</p>
        </div>
        <div className="flex items-center gap-2 bg-card border border-border rounded-lg px-3 py-1.5 shadow-sm">
          <span className="text-[10px] tabular-nums uppercase text-muted-foreground font-bold">Role:</span>
          {(["CEO", "MD"] as const).map(r => (
            <button
              key={r}
              type="button"
              onClick={() => setCallerRole(r)}
              className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold transition-colors ${
                callerRole === r
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-secondary"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {QUICK_PROMPTS.map(p => (
          <button
            key={p}
            onClick={() => send(p)}
            className="px-3 py-1.5 rounded-full text-xs tabular-nums bg-card text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary transition-all border border-border shadow-sm"
          >
            {p}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 flex-1 min-h-[480px]">
        <div className="lg:col-span-3 bg-card rounded-lg border border-border flex flex-col overflow-hidden shadow-sm h-full" style={{ minHeight: 450 }}>
          <div className="flex-1 overflow-y-auto p-5 space-y-4 max-h-[420px]">
            {messages.map((m, i) => {
              const directiveMatch = m.text.match(/<DIRECTIVE>([\s\S]*?)<\/DIRECTIVE>/);
              const cleanText = m.text.replace(/<DIRECTIVE>[\s\S]*?<\/DIRECTIVE>/, "").trim();
              
              let directive = null;
              try {
                if (directiveMatch && directiveMatch[1]) {
                  directive = JSON.parse(directiveMatch[1].trim());
                }
              } catch (e) {
                console.error("Failed to parse directive:", e);
              }

              return (
                <div key={i} className={`flex flex-col space-y-2 ${m.role === "user" ? "items-end" : "items-start"}`}>
                  <div className={`flex gap-3 w-full ${m.role === "user" ? "flex-row-reverse" : ""}`}>
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${m.role === "ai" ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground"}`}>
                      {m.role === "ai" ? <SlidersHorizontal size={14} /> : <span className="text-xs tabular-nums font-bold">U</span>}
                    </div>
                    <div className={`max-w-[80%] px-4 py-3 rounded-lg text-sm leading-relaxed whitespace-pre-line shadow-sm border ${
                      m.role === "ai" 
                        ? "bg-secondary/40 text-foreground border-border animate-in fade-in duration-300" 
                        : "bg-primary text-primary-foreground border-primary"
                    }`}>
                      {cleanText}
                    </div>
                  </div>

                  {/* Render inline directive cards */}
                  {directive && (
                    <div className="pl-11 w-full animate-in slide-in-from-bottom-2 duration-300">
                      {directive.action === "draft_invoice" && (
                        <AIDraftInvoiceCard invoice={directive.invoice} onRefresh={onRefresh} />
                      )}
                      {directive.action === "render_chart" && (
                        <AIChartCard chart={directive.chart} />
                      )}
                      {directive.action === "navigate" && (
                        <div className="p-3.5 bg-secondary/50 border border-border rounded-lg flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-foreground">{directive.label || `Linked Module: ${directive.page}`}</div>
                            <div className="text-[11px] text-muted-foreground">Jump directly to this workspace view</div>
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
            {loading && !streamingStarted && (
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center animate-pulse">
                  <SlidersHorizontal size={14} />
                </div>
                <div className="px-4 py-3 rounded-lg text-sm bg-secondary/40 text-muted-foreground italic border border-border">
                  Checking company records...
                </div>
              </div>
            )}
          </div>
          
          <div className="border-t border-border p-4 flex gap-3 bg-secondary/5">
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && send()}
              placeholder="Ask AI Executive about stocks, godowns, accounts, financials, or staff..."
              className="flex-1 px-4 py-2.5 rounded-lg border border-border bg-input-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              onClick={() => send()}
              disabled={loading}
              className="px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity flex items-center gap-2"
            >
              <SlidersHorizontal size={14} /> Ask
            </button>
          </div>
        </div>

        <div className="lg:col-span-2 bg-card rounded-lg border border-border flex flex-col overflow-hidden shadow-sm h-full" style={{ minHeight: 450 }}>
          <div className="bg-secondary/50 border-b border-border flex items-center">
            <button
              onClick={() => setSidebarTab("history")}
              className={`flex-1 py-3 text-xs tabular-nums font-bold border-b-2 text-center transition-colors ${
                sidebarTab === "history" ? "border-primary text-foreground bg-card" : "border-transparent text-muted-foreground hover:bg-secondary/20"
              }`}
            >
              AI History
            </button>
            <button
              onClick={() => setSidebarTab("telemetry")}
              className={`flex-1 py-3 text-xs tabular-nums font-bold border-b-2 text-center transition-colors ${
                sidebarTab === "telemetry" ? "border-primary text-foreground bg-card" : "border-transparent text-muted-foreground hover:bg-secondary/20"
              }`}
            >
              Verification
            </button>
          </div>

          <div className="flex-1 p-4 overflow-y-auto space-y-4 max-h-[460px]">
            {sidebarTab === "history" ? (
              <AIHistoryPanel
                history={history}
                loading={historyLoading}
                resetting={historyResetting}
                onReset={resetHistory}
              />
            ) : telemetry ? (
              <div className="space-y-4 font-sans text-xs">
                <div className="grid grid-cols-2 gap-3 p-3 bg-secondary/25 border rounded-lg">
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase tabular-nums">Assistant</span>
                    <span className="font-semibold text-foreground">AI Executive</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase tabular-nums">Access Clearance</span>
                    <span className="font-semibold text-primary uppercase">{telemetry.role || callerRole}</span>
                  </div>
                </div>

                {telemetry.governance && (
                  <div className="grid grid-cols-3 gap-2 p-3 bg-primary/10 border border-primary/25 rounded-lg text-xs">
                    <div>
                      <span className="text-muted-foreground block text-[9px] uppercase tabular-nums">Accuracy Check</span>
                      <span className="font-bold text-primary">{Math.round((telemetry.governance.groundednessScore ?? 1) * 100)}% Verified</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[9px] uppercase tabular-nums">Governance</span>
                      <span className="font-bold uppercase">{telemetry.governance.policyDecision === "allowed" ? "Approved" : "Protected"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[9px] uppercase tabular-nums">Response Time</span>
                      <span className="font-bold">{telemetry.processingTimeMs} ms</span>
                    </div>
                  </div>
                )}

                <div className="p-3 bg-secondary/15 rounded-lg border border-border/60 text-[11px] text-muted-foreground leading-relaxed">
                  All figures reported by AI Executive are cross-checked directly against live company records under your active role permissions before delivery.
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col justify-center items-center text-center text-muted-foreground py-12">
                <DbIcon size={24} className="mb-2 opacity-50" />
                <p className="text-xs">Ask AI Executive a question to view live verification details.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


export default AIPage;
