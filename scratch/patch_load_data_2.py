with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

target = """      const keyProd = `company_${activeCompanyId}_products`;
      const savedProd = localStorage.getItem(keyProd);
      if (savedProd) {
        setProducts(JSON.parse(savedProd));
      } else {
        const fallbackProd = localStorage.getItem("trading_app_products");
        if (activeCompanyId === "fb_evening" && fallbackProd) {
          const parsed = JSON.parse(fallbackProd);
          setProducts(parsed);
          localStorage.setItem(keyProd, JSON.stringify(parsed));
        } else {
          setProducts([]);
        }
      }

      const keyEntries = `company_${activeCompanyId}_stock_entries`;
      const savedEntries = localStorage.getItem(keyEntries);
      if (savedEntries) {
        const rawEntries: StockEntry[] = JSON.parse(savedEntries);
        if (rawEntries && rawEntries.length > 0) {
          setEntries(rawEntries.map(e => ({ ...e, subTotal: getStockEntrySubTotal(e), grandTotal: getStockEntryGrandTotal(e) })));
        } else {
          setEntries(DEFAULT_INITIAL_STOCK_ENTRIES.map(e => ({ ...e, subTotal: getStockEntrySubTotal(e), grandTotal: getStockEntryGrandTotal(e) })));
          localStorage.setItem(keyEntries, JSON.stringify(DEFAULT_INITIAL_STOCK_ENTRIES));
        }
      } else {
        const fallbackEntries = localStorage.getItem("trading_app_stock_entries");
        if (fallbackEntries) {
          const parsed: StockEntry[] = JSON.parse(fallbackEntries);
          if (parsed && parsed.length > 0) {
            setEntries(parsed.map(e => ({ ...e, subTotal: getStockEntrySubTotal(e), grandTotal: getStockEntryGrandTotal(e) })));
            localStorage.setItem(keyEntries, JSON.stringify(parsed));
          } else {
            setEntries(DEFAULT_INITIAL_STOCK_ENTRIES.map(e => ({ ...e, subTotal: getStockEntrySubTotal(e), grandTotal: getStockEntryGrandTotal(e) })));
            localStorage.setItem(keyEntries, JSON.stringify(DEFAULT_INITIAL_STOCK_ENTRIES));
          }
        } else {
          setEntries(DEFAULT_INITIAL_STOCK_ENTRIES.map(e => ({ ...e, subTotal: getStockEntrySubTotal(e), grandTotal: getStockEntryGrandTotal(e) })));
          localStorage.setItem(keyEntries, JSON.stringify(DEFAULT_INITIAL_STOCK_ENTRIES));
        }
      }

      const keyVouchers = `company_${activeCompanyId}_vouchers`;
      const savedVouchers = localStorage.getItem(keyVouchers);
      if (savedVouchers) {
        setVouchers(JSON.parse(savedVouchers));
      } else {
        setVouchers([]);
      }

      const keyCust = `company_${activeCompanyId}_customers`;
      const savedCust = localStorage.getItem(keyCust);
      if (savedCust) {
        setCustomers(JSON.parse(savedCust));
      } else {
        const fallbackCust = localStorage.getItem("trading_app_customers");
        if (activeCompanyId === "fb_evening" && fallbackCust) {
          const parsed = JSON.parse(fallbackCust);
          setCustomers(parsed);
          localStorage.setItem(keyCust, JSON.stringify(parsed));
        } else {
          setCustomers([]);
        }
      }

      const keySupp = `company_${activeCompanyId}_suppliers`;
      const savedSupp = localStorage.getItem(keySupp);
      if (savedSupp) {
        setSuppliers(JSON.parse(savedSupp));
      } else {
        const fallbackSupp = localStorage.getItem("trading_app_suppliers");
        if (activeCompanyId === "fb_evening" && fallbackSupp) {
          const parsed = JSON.parse(fallbackSupp);
          setSuppliers(parsed);
          localStorage.setItem(keySupp, JSON.stringify(parsed));
        } else {
          setSuppliers([]);
        }
      }"""

replacement = """      const keyProd = `company_${activeCompanyId}_products`;
      const savedProd = localStorage.getItem(keyProd);
      let localProds: Product[] = savedProd ? JSON.parse(savedProd) : [];
      if (!savedProd && activeCompanyId === "fb_evening") {
        const fallbackProd = localStorage.getItem("trading_app_products");
        if (fallbackProd) localProds = JSON.parse(fallbackProd);
      }

      // Merge server products and local products
      const prodMap = new Map<string, Product>();
      [...serverProds, ...localProds].forEach(p => { if (p && p.id && !prodMap.has(p.id)) prodMap.set(p.id, p); });
      const finalProds = Array.from(prodMap.values());
      setProducts(finalProds);
      if (finalProds.length > 0) localStorage.setItem(keyProd, JSON.stringify(finalProds));

      const keyEntries = `company_${activeCompanyId}_stock_entries`;
      const savedEntries = localStorage.getItem(keyEntries);
      let localEntries: StockEntry[] = savedEntries ? JSON.parse(savedEntries) : [];
      if (!savedEntries && activeCompanyId === "fb_evening") {
        const fallbackEntries = localStorage.getItem("trading_app_stock_entries");
        if (fallbackEntries) localEntries = JSON.parse(fallbackEntries);
      }

      const entryMap = new Map<string, StockEntry>();
      [...serverEntries, ...localEntries].forEach(e => { if (e && e.id && !entryMap.has(e.id)) entryMap.set(e.id, e); });
      let finalEntries = Array.from(entryMap.values());
      if (finalEntries.length === 0) finalEntries = DEFAULT_INITIAL_STOCK_ENTRIES;

      setEntries(finalEntries.map(e => ({ ...e, subTotal: getStockEntrySubTotal(e), grandTotal: getStockEntryGrandTotal(e) })));
      if (finalEntries.length > 0) localStorage.setItem(keyEntries, JSON.stringify(finalEntries));

      const keyVouchers = `company_${activeCompanyId}_vouchers`;
      const savedVouchers = localStorage.getItem(keyVouchers);
      let localVouchers: Voucher[] = savedVouchers ? JSON.parse(savedVouchers) : [];

      const voucherMap = new Map<string, Voucher>();
      [...serverVouchers, ...localVouchers].forEach(v => { if (v && v.id && !voucherMap.has(v.id)) voucherMap.set(v.id, v); });
      const finalVouchers = Array.from(voucherMap.values());
      setVouchers(finalVouchers);
      if (finalVouchers.length > 0) localStorage.setItem(keyVouchers, JSON.stringify(finalVouchers));

      const keyCust = `company_${activeCompanyId}_customers`;
      const savedCust = localStorage.getItem(keyCust);
      let localCust: Customer[] = savedCust ? JSON.parse(savedCust) : [];
      if (!savedCust && activeCompanyId === "fb_evening") {
        const fallbackCust = localStorage.getItem("trading_app_customers");
        if (fallbackCust) localCust = JSON.parse(fallbackCust);
      }

      const custMap = new Map<string, Customer>();
      [...serverCust, ...localCust].forEach(c => { if (c && c.id && !custMap.has(c.id)) custMap.set(c.id, c); });
      const finalCust = Array.from(custMap.values());
      setCustomers(finalCust);
      if (finalCust.length > 0) localStorage.setItem(keyCust, JSON.stringify(finalCust));

      const keySupp = `company_${activeCompanyId}_suppliers`;
      const savedSupp = localStorage.getItem(keySupp);
      let localSupp: Supplier[] = savedSupp ? JSON.parse(savedSupp) : [];
      if (!savedSupp && activeCompanyId === "fb_evening") {
        const fallbackSupp = localStorage.getItem("trading_app_suppliers");
        if (fallbackSupp) localSupp = JSON.parse(fallbackSupp);
      }

      const suppMap = new Map<string, Supplier>();
      [...serverSupp, ...localSupp].forEach(s => { if (s && s.id && !suppMap.has(s.id)) suppMap.set(s.id, s); });
      const finalSupp = Array.from(suppMap.values());
      setSuppliers(finalSupp);
      if (finalSupp.length > 0) localStorage.setItem(keySupp, JSON.stringify(finalSupp));"""

if target in content:
    content = content.replace(target, replacement, 1)
    with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
        f.write(content)
    print("SUCCESS: Merged backend and local storage loading in App.tsx!")
else:
    print("ERROR: Target not found in App.tsx")
