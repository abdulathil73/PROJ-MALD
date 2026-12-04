import { useMemo } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell
} from "recharts";
import {
  TrendingUp, TrendingDown, ArrowDownToLine
} from "lucide-react";
import type { Product, StockEntry, Analytics } from "../types";
import {
  isFinancialEntry, fmt
} from "../utils/appUtils";
import {
  StatCard
} from "../components/SharedWidgets";

// ─── P&L Page ────────────────────────────────────────────────────────────────

function PLPage({ products, entries = [], analytics }: { products: Product[]; entries?: StockEntry[]; analytics: Analytics | null }) {
  const overall = useMemo(() => {
    let rev = analytics ? analytics.revenue : 0;
    let cost = analytics ? analytics.cost : 0;

    if (rev === 0 && cost === 0 && entries.length > 0) {
      entries.forEach(e => {
        if (!isFinancialEntry(e)) return;
        const amt = (typeof e.grandTotal === "number" && e.grandTotal > 0)
          ? e.grandTotal
          : (e.items && e.items.length > 0)
            ? e.items.reduce((s, i) => s + (i.grandTotal || i.subTotal || (i.quantity * i.pricePerUnit)), 0)
            : (e.quantity || 0) * (e.pricePerUnit || 0);
        if (e.type === "out") rev += amt;
        else if (e.type === "in") cost += amt;
      });
    }
    return { revenue: rev, cost: cost, profit: rev - cost };
  }, [analytics, entries]);

  const perProduct = useMemo(() => {
    return products.map(p => {
      const pl = analytics?.productPL?.[p.id];
      if (pl && (pl.revenue > 0 || pl.cost > 0)) {
        return { ...p, revenue: pl.revenue, cost: pl.cost, profit: pl.profit, sold: pl.sold };
      }
      let pRev = 0, pSold = 0;
      entries.forEach(e => {
        if (e.type !== "out" || !isFinancialEntry(e)) return;
        if (e.items && e.items.length > 0) {
          e.items.forEach(i => {
            if (i.productId === p.id) {
              pRev += i.grandTotal || i.subTotal || (i.quantity * i.pricePerUnit);
              pSold += i.quantity;
            }
          });
        } else if (e.productId === p.id) {
          pRev += e.grandTotal || (e.quantity * e.pricePerUnit);
          pSold += e.quantity;
        }
      });
      const pCost = pSold * (p.buyPrice || 0);
      return { ...p, revenue: pRev, cost: pCost, profit: pRev - pCost, sold: pSold };
    }).filter(p => p.revenue > 0 || p.cost > 0 || p.sold > 0);
  }, [products, analytics, entries]);

  const chartData = useMemo(() => {
    return perProduct.map(p => ({
      name: p.name,
      profit: p.profit,
    })).sort((a, b) => b.profit - a.profit);
  }, [perProduct]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold text-foreground font-serif">Profit & Loss Statement</h1>
        <p className="text-muted-foreground text-sm mt-1">Real-time ledger margins, consolidated revenue, and product profitability</p>
      </div>

      {(() => {
        const plPct = overall.revenue > 0 ? (overall.profit / overall.revenue) * 100 : 0;
        const plPctStr = `${plPct >= 0 ? "+" : ""}${plPct.toFixed(2)}%`;
        return (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatCard label="Consolidated Sales Revenue" value={fmt(overall.revenue)} icon={TrendingUp} />
            <StatCard label="Cost of Goods Sold (COGS)" value={fmt(overall.cost)} icon={ArrowDownToLine} />
            <StatCard
              label="Net Operating Surplus / Profit"
              value={`${fmt(overall.profit)} (${plPctStr})`}
              sub={`${plPctStr} Operations Margin • ${overall.profit >= 0 ? "Trading Surplus" : "Trading Deficit"}`}
              icon={overall.profit >= 0 ? TrendingUp : TrendingDown}
              accent
            />
          </div>
        );
      })()}

      {/* P&L Breakdown Table */}
      <div className="bg-card border border-border rounded-xl shadow-sm p-5 space-y-4">
        <h3 className="font-serif font-bold text-lg text-foreground border-b border-border pb-2 flex items-center justify-between">
          <span>Profit & Loss Trading Statement</span>
          <span className="text-xs font-mono font-normal text-muted-foreground">Live Financial Summary</span>
        </h3>
        
        <div className="space-y-3 font-mono text-xs">
          <div className="flex justify-between font-bold text-foreground bg-secondary/20 p-2.5 rounded-lg">
            <span>TRADING REVENUE (SALES OUTFLOW)</span>
            <span className="text-emerald-600">{fmt(overall.revenue)}</span>
          </div>
          <div className="pl-4 space-y-1.5 text-muted-foreground">
            <div className="flex justify-between">
              <span>Gross Sales Invoices (Domestic & Wholesale Export)</span>
              <span>{fmt(overall.revenue)}</span>
            </div>
          </div>

          <div className="flex justify-between font-bold text-foreground bg-secondary/20 p-2.5 rounded-lg mt-3">
            <span>LESS: COST OF GOODS SOLD (PROCUREMENT & ACQUISITION)</span>
            <span className="text-blue-600">{fmt(overall.cost)}</span>
          </div>
          <div className="pl-4 space-y-1.5 text-muted-foreground">
            <div className="flex justify-between">
              <span>Purchase Invoices & Inventory Cost Placed</span>
              <span>{fmt(overall.cost)}</span>
            </div>
          </div>

          <div className="flex justify-between font-black text-sm text-foreground bg-emerald-500/10 border border-emerald-500/30 p-3 rounded-xl mt-4">
            <span className="uppercase tracking-wider">NET TRADING SURPLUS / PROFIT</span>
            <span className={overall.profit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}>
              {fmt(overall.profit)}
            </span>
          </div>
        </div>
      </div>

      {perProduct.length > 0 && (
        <div className="bg-card rounded-xl border border-border p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground">Product Level Profitability Breakdown</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs border-collapse">
              <thead>
                <tr className="bg-secondary/40 border-b border-border text-[10px] text-muted-foreground uppercase">
                  <th className="py-2.5 px-3">Product Name</th>
                  <th className="py-2.5 px-2 text-right">Units Sold</th>
                  <th className="py-2.5 px-3 text-right">Sales Revenue</th>
                  <th className="py-2.5 px-3 text-right">Goods Cost</th>
                  <th className="py-2.5 px-3 text-right">Net Profit / Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50 text-foreground">
                {perProduct.map(p => {
                  const marginPct = p.revenue > 0 ? (p.profit / p.revenue) * 100 : 0;
                  return (
                    <tr key={p.id} className="hover:bg-secondary/20">
                      <td className="py-2 px-3 font-bold">{p.name} <span className="text-muted-foreground font-normal">({p.category})</span></td>
                      <td className="py-2 px-2 text-right">{p.sold} {p.unit}</td>
                      <td className="py-2 px-3 text-right text-emerald-600 font-bold">{fmt(p.revenue)}</td>
                      <td className="py-2 px-3 text-right text-muted-foreground">{fmt(p.cost)}</td>
                      <td className={`py-2 px-3 text-right font-bold ${p.profit >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                        {fmt(p.profit)} ({marginPct >= 0 ? '+' : ''}{marginPct.toFixed(1)}%)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {chartData.length > 0 && (
        <div className="bg-card rounded-xl border border-border p-5 shadow-sm">
          <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4">Profit Breakdown Chart</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartData} layout="vertical" margin={{ left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
              <XAxis type="number" tickFormatter={v => `MVR ${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 10, fontFamily: "Outfit" }} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fontFamily: "Outfit" }} width={90} />
              <Tooltip formatter={(v: any) => fmt(v)} contentStyle={{ fontFamily: "Inter", fontSize: 12, borderRadius: 8, border: "1px solid var(--border)" }} />
              <Bar dataKey="profit" radius={[0, 3, 3, 0]}>
                {chartData.map((entry, index) => (
                  <Cell key={index} fill={entry.profit >= 0 ? "#10b981" : "#ef4444"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}


export default PLPage;
