// Global blacklist of removed legacy demo products
const REMOVED_PRODUCT_IDS = new Set([
  "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9",
  "p_user_10", "p_user_38", "p_user_40", "p_user_41", "p_user_42", "p_user_43", "p_user_44",
  "p_d1", "p_f1", "p_v1", "p_p1", "p_pk1", "p_m1", "p_fr1"
]);

const REMOVED_PRODUCT_NAMES = new Set([
  "saffron", "cardamom", "turmeric", "black pepper", "almonds", "cashew nuts",
  "pistachios", "mangoes", "fresh onions", "olive oil-fgragrata-12x500ml",
  "beans", "coconut powder-royal-12x1kg", "full cream milk-promes-12x1ltr",
  "cashew", "local lettuce-bag", "pista", "anchor butter 250g", "jasmine rice 25kg",
  "local lettuce 5kg", "chicken whole 10x1200g", "corrugated cartons 50s",
  "garam masala 1kg", "frozen beef cutlet 5kg"
]);

export const isRemovedProduct = (p: any): boolean => {
  if (!p) return true;
  const pId = p.id ? String(p.id) : "";
  const pName = p.name ? String(p.name).toLowerCase().trim() : "";
  if (pId && REMOVED_PRODUCT_IDS.has(pId)) return true;
  if (pName && REMOVED_PRODUCT_NAMES.has(pName)) return true;
  if (typeof window !== "undefined") {
    try {
      const blRaw = localStorage.getItem("deleted_products_blacklist");
      if (blRaw) {
        const blacklist: string[] = JSON.parse(blRaw);
        if (pId && blacklist.includes(pId)) return true;
        if (pName && blacklist.includes(pName)) return true;
      }
    } catch (e) {}
  }
  return false;
};

/**
 * Remove product id(s) and name(s) from the browser's deleted_products_blacklist
 * whenever a product is newly created or confirmed active in PostgreSQL.
 */
export const unblacklistProducts = (items: Array<{ id?: string; name?: string } | null | undefined>): void => {
  if (typeof window === "undefined" || !Array.isArray(items) || items.length === 0) return;
  try {
    const blRaw = localStorage.getItem("deleted_products_blacklist");
    if (!blRaw) return;
    const blacklist: string[] = JSON.parse(blRaw);
    if (!Array.isArray(blacklist) || blacklist.length === 0) return;

    const toRestore = new Set<string>();
    for (const item of items) {
      if (!item) continue;
      if (item.id) toRestore.add(String(item.id).toLowerCase().trim());
      if (item.name) toRestore.add(String(item.name).toLowerCase().trim());
    }
    if (toRestore.size === 0) return;

    const next = blacklist.filter((entry) => !toRestore.has(String(entry || "").toLowerCase().trim()));
    if (next.length !== blacklist.length) {
      localStorage.setItem("deleted_products_blacklist", JSON.stringify(next));
    }
  } catch (e) {}
};

export const unblacklistProduct = (id?: string, name?: string): void => {
  unblacklistProducts([{ id, name }]);
};

// One-time full purge of all stale/legacy localStorage business data caches so deleted records never resurrect.
// PostgreSQL is the sole authoritative database; do NOT re-seed hardcoded categories, godowns, or demo users.
if (typeof window !== "undefined") {
  try {
    const PURGE_FLAG = "rjgoc_local_data_purge_v1";
    if (!localStorage.getItem(PURGE_FLAG)) {
      const companyIds = ["city_sales", "fb_evening", "fb_fihara", "annlee", "all"];
      const companySuffixes = [
        "products",
        "customers",
        "suppliers",
        "users",
        "stock_entries",
        "vouchers",
        "spoilage",
        "spoilages",
        "master_categories",
        "master_groups",
        "master_ledgers",
        "master_units",
        "master_packings",
        "master_godowns",
        "godowns_list",
        "godowns_metadata",
        "payroll_attendance",
        "payroll_salary_sheets",
      ];

      companyIds.forEach((cId) => {
        companySuffixes.forEach((suffix) => {
          localStorage.removeItem(`company_${cId}_${suffix}`);
        });
      });

      const globalKeysToRemove = [
        "custom_products_v2",
        "trading_app_products",
        "trading_app_customers",
        "trading_app_suppliers",
        "trading_app_stock_entries",
        "trading_app_vouchers",
        "master_catalog_products",
        "master_categories",
        "master_groups",
        "master_ledgers",
        "master_units",
        "master_packings",
        "master_godowns",
        "master_users",
        "daily_closing_stocks",
        "stock_entries",
        "vouchers",
        "spoilages",
        "deleted_products_blacklist",
      ];

      globalKeysToRemove.forEach((key) => localStorage.removeItem(key));
      localStorage.setItem(PURGE_FLAG, "done");
    }

    // Always clean any removed demo items if present in product caches
    const keysToClean = [
      "custom_products_v2", "trading_app_products", "master_catalog_products",
      "company_fb_evening_products", "company_fb_fihara_products",
      "company_annlee_products", "company_city_sales_products", "company_all_products"
    ];
    keysToClean.forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter((p: any) => !isRemovedProduct(p));
            localStorage.setItem(key, JSON.stringify(cleaned));
          }
        } catch (e) {}
      }
    });
  } catch (e) {}
}
