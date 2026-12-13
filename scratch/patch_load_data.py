with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

target = """  const loadData = () => {
    setLoading(true);
    try {
      if (activeCompanyId === "all") {"""

replacement = """  const loadData = async () => {
    setLoading(true);
    try {
      // 1. Fetch live database state from server API
      let serverProds: Product[] = [];
      let serverEntries: StockEntry[] = [];
      let serverVouchers: Voucher[] = [];
      let serverCust: Customer[] = [];
      let serverSupp: Supplier[] = [];
      let serverSpoil: SpoilageRecord[] = [];

      try {
        const [pRes, eRes, vRes, cRes, sRes, spRes] = await Promise.all([
          fetch("/api/products").catch(() => null),
          fetch("/api/entries").catch(() => null),
          fetch("/api/vouchers").catch(() => null),
          fetch("/api/customers").catch(() => null),
          fetch("/api/suppliers").catch(() => null),
          fetch("/api/spoilages").catch(() => null),
        ]);

        if (pRes && pRes.ok) serverProds = await pRes.json();
        if (eRes && eRes.ok) serverEntries = await eRes.json();
        if (vRes && vRes.ok) serverVouchers = await vRes.json();
        if (cRes && cRes.ok) serverCust = await cRes.json();
        if (sRes && sRes.ok) serverSupp = await sRes.json();
        if (spRes && spRes.ok) serverSpoil = await spRes.json();
      } catch (err) {
        console.warn("Backend server API fetch error, using local storage fallback", err);
      }

      if (activeCompanyId === "all") {"""

if target in content:
    content = content.replace(target, replacement, 1)
    with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
        f.write(content)
    print("SUCCESS: Replaced loadData header in App.tsx!")
else:
    print("ERROR: Target string not found in App.tsx")
