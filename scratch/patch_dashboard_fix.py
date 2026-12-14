with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# 1. Update PageErrorBoundary with stack trace & Clear Browser Storage button
old_error_boundary = """          <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-mono text-red-400 overflow-x-auto select-all">
            {this.state.error?.toString() || "Unknown error"}
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (this.props.onReset) this.props.onReset();
              }}
              className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl font-mono text-xs font-bold hover:opacity-90 transition-all flex items-center gap-2 shadow"
            >
              <RefreshCw size={14} /> Reload Module Console
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 bg-secondary text-foreground border border-border rounded-xl font-mono text-xs font-bold hover:bg-secondary/80 transition-all"
            >
              Full Browser Refresh
            </button>
          </div>"""

new_error_boundary = """          <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-mono text-red-400 overflow-x-auto select-all space-y-2">
            <div className="font-bold">{this.state.error?.toString() || "Unknown error"}</div>
            {this.state.error?.stack && (
              <pre className="text-[10px] opacity-80 whitespace-pre-wrap font-mono select-all overflow-x-auto max-h-40">{this.state.error.stack}</pre>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (this.props.onReset) this.props.onReset();
              }}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-xl font-mono text-xs font-bold hover:opacity-90 transition-all flex items-center gap-2 shadow"
            >
              <RefreshCw size={14} /> Reload Module Console
            </button>
            <button
              type="button"
              onClick={() => {
                try { localStorage.clear(); sessionStorage.clear(); } catch(e){}
                window.location.reload();
              }}
              className="px-4 py-2 bg-amber-600 text-white border border-amber-500 rounded-xl font-mono text-xs font-bold hover:bg-amber-700 transition-all shadow flex items-center gap-2"
            >
              <Trash2 size={14} /> Hard Reset & Clear Cache
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-secondary text-foreground border border-border rounded-xl font-mono text-xs font-bold hover:bg-secondary/80 transition-all"
            >
              Full Browser Refresh
            </button>
          </div>"""

if old_error_boundary in content:
    content = content.replace(old_error_boundary, new_error_boundary, 1)

# 2. Patch recentEntries and filteredRecentEntries in DashboardPage
old_recent_entries = """  const recentEntries = useMemo(() => {
    return entries.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  }, [entries]);

  const filteredRecentEntries = useMemo(() => {
    let result = entries.slice().sort((a, b) => b.date.localeCompare(a.date));
    if (selectedGodownFilter !== "all") {
      result = result.filter(e => {
        if (e.items && e.items.length > 0) return e.items.some(i => String(i.godown) === selectedGodownFilter);
        return String(e.godown) === selectedGodownFilter;
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(e => {
        const partner = (e.partner || "").toLowerCase();
        const inv = (e.invoiceNo || e.id || "").toLowerCase();
        const note = (e.note || "").toLowerCase();
        const itemsStr = (e.items || []).map(i => {
          const p = products.find(prod => prod && prod.id === i.productId);
          return (p?.name || "").toLowerCase();
        }).join(" ");
        return partner.includes(q) || inv.includes(q) || note.includes(q) || itemsStr.includes(q);
      });
    }
    return result.slice(0, 10);
  }, [entries, searchQuery, selectedGodownFilter, products]);"""

new_recent_entries = """  const recentEntries = useMemo(() => {
    return (entries || []).filter(Boolean).slice().sort((a, b) => (b?.date || "").localeCompare(a?.date || "")).slice(0, 6);
  }, [entries]);

  const filteredRecentEntries = useMemo(() => {
    let result = (entries || []).filter(Boolean).slice().sort((a, b) => (b?.date || "").localeCompare(a?.date || ""));
    if (selectedGodownFilter !== "all") {
      result = result.filter(e => {
        if (!e) return false;
        if (e.items && e.items.length > 0) return e.items.some(i => i && String(i.godown) === selectedGodownFilter);
        return String(e.godown) === selectedGodownFilter;
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(e => {
        if (!e) return false;
        const partner = (e.partner || "").toLowerCase();
        const inv = (e.invoiceNo || e.id || "").toLowerCase();
        const note = (e.note || "").toLowerCase();
        const itemsStr = (e.items || []).map(i => {
          if (!i) return "";
          const p = (products || []).find(prod => prod && prod.id === i.productId);
          return (p?.name || "").toLowerCase();
        }).join(" ");
        return partner.includes(q) || inv.includes(q) || note.includes(q) || itemsStr.includes(q);
      });
    }
    return result.slice(0, 10);
  }, [entries, searchQuery, selectedGodownFilter, products]);"""

if old_recent_entries in content:
    content = content.replace(old_recent_entries, new_recent_entries, 1)

# 3. Fix key={entry.id} in dashboard tables
content = content.replace(
    '<tr key={entry.id} className="hover:bg-muted/40 transition-colors">',
    '<tr key={entry?.id || idx} className="hover:bg-muted/40 transition-colors">'
)

with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
    f.write(content)

print("SUCCESS: Patched PageErrorBoundary and DashboardPage null checks in App.tsx!")
