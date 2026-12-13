with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# 1. Add null check at start of ShipmentLedBoardCard
old_card_start = """function ShipmentLedBoardCard({ ship, products, idx }: { ship: StockEntry; products: Product[]; idx: number }) {"""
new_card_start = """function ShipmentLedBoardCard({ ship, products, idx }: { ship: StockEntry; products: Product[]; idx: number }) {
  if (!ship) return null;"""

if old_card_start in content:
    content = content.replace(old_card_start, new_card_start, 1)

# 2. Fix ShipmentLedgerBoard while loop and empty state
old_board = """function ShipmentLedgerBoard({ products, entries }: { products: Product[]; entries: StockEntry[] }) {
  const lastShipments = useMemo(() => {
    const sorted = entries.slice().sort((a, b) => b.date.localeCompare(a.date));
    const result = sorted.slice(0, 9);

    const sampleFallbacks = DEFAULT_INITIAL_STOCK_ENTRIES;

    while (result.length < 9) {
      result.push(sampleFallbacks[result.length]);
    }

    return result;
  }, [entries]);

  return (
    <div className="bg-card rounded-xl border border-border p-4 space-y-3.5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border pb-3 gap-2">
        <h3 className="text-sm font-mono font-black uppercase tracking-wider text-foreground flex items-center gap-2">
          <Truck size={18} className="text-emerald-500" /> Live Shipments & Cargo Logistics Status
        </h3>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-primary font-mono bg-primary/10 px-2.5 py-1 rounded-lg border border-primary/20 font-bold">
            <RefreshCw size={13} className="animate-spin text-primary" /> Live Sync Active
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {lastShipments.map((ship, idx) => (
          <ShipmentLedBoardCard key={ship.id || idx} ship={ship} products={products} idx={idx} />
        ))}
      </div>
    </div>
  );
}"""

new_board = """function ShipmentLedgerBoard({ products, entries }: { products: Product[]; entries: StockEntry[] }) {
  const lastShipments = useMemo(() => {
    const sorted = (entries || []).filter(Boolean).slice().sort((a, b) => (b?.date || "").localeCompare(a?.date || ""));
    return sorted.slice(0, 9);
  }, [entries]);

  if (!lastShipments || lastShipments.length === 0) {
    return (
      <div className="bg-card rounded-xl border border-border p-6 text-center space-y-2 shadow-sm font-mono text-xs">
        <Truck size={28} className="mx-auto text-muted-foreground/60 animate-bounce mb-1" />
        <p className="font-bold text-foreground">No Live Shipments or Stock Movements Recorded</p>
        <p className="text-muted-foreground text-[11px]">When you record purchase bills, GRN, or sales invoices, real-time cargo cards will appear here.</p>
      </div>
    );
  }

  return (
    <div className="bg-card rounded-xl border border-border p-4 space-y-3.5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border pb-3 gap-2">
        <h3 className="text-sm font-mono font-black uppercase tracking-wider text-foreground flex items-center gap-2">
          <Truck size={18} className="text-emerald-500" /> Live Shipments & Cargo Logistics Status
        </h3>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-primary font-mono bg-primary/10 px-2.5 py-1 rounded-lg border border-primary/20 font-bold">
            <RefreshCw size={13} className="animate-spin text-primary" /> Live Sync Active
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {lastShipments.map((ship, idx) => (
          <ShipmentLedBoardCard key={ship?.id || idx} ship={ship} products={products} idx={idx} />
        ))}
      </div>
    </div>
  );
}"""

if old_board in content:
    content = content.replace(old_board, new_board, 1)
    print("SUCCESS: Replaced ShipmentLedgerBoard definition in App.tsx!")
else:
    print("WARNING: Exact old_board string not found, attempting fallback replacement...")
    # fallback replace while loop
    content = content.replace(
        "while (result.length < 9) {\n      result.push(sampleFallbacks[result.length]);\n    }",
        "// Fixed: do not push undefined when sampleFallbacks is empty"
    )
    content = content.replace(
        "const sampleFallbacks = DEFAULT_INITIAL_STOCK_ENTRIES;",
        "// sampleFallbacks removed"
    )

with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
    f.write(content)

print("SUCCESS: Patched ShipmentLedgerBoard bug in App.tsx!")
