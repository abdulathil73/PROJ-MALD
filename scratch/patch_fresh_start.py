with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# 1. Clear DEFAULT_INITIAL_STOCK_ENTRIES array contents
import re

content = re.sub(
    r'export const DEFAULT_INITIAL_STOCK_ENTRIES: StockEntry\[\] = \[\s*\{[\s\S]*?\}\s*\];',
    'export const DEFAULT_INITIAL_STOCK_ENTRIES: StockEntry[] = [];',
    content
)

# 2. Remove fallback override in loadData
content = content.replace(
    'if (finalEntries.length === 0) finalEntries = DEFAULT_INITIAL_STOCK_ENTRIES;',
    '// Fresh start: no default sample entries injected'
)

# 3. Add fresh slate localStorage wipe block at the beginning of loadData
fresh_slate_code = """  const loadData = async () => {
    setLoading(true);
    try {
      // Automatic fresh slate: clear any pre-existing sample/mock browser storage
      if (typeof window !== "undefined" && !localStorage.getItem("app_fresh_slate_v1")) {
        const keysToRemove = [
          "trading_app_products", "trading_app_stock_entries", "trading_app_customers", "trading_app_suppliers",
          "company_fb_evening_products", "company_fb_evening_stock_entries", "company_fb_evening_vouchers",
          "company_fb_evening_customers", "company_fb_evening_suppliers", "company_fb_evening_spoilage",
          "company_fb_fihara_products", "company_fb_fihara_stock_entries", "company_fb_fihara_vouchers",
          "company_fb_fihara_customers", "company_fb_fihara_suppliers", "company_fb_fihara_spoilage",
          "company_annlee_products", "company_annlee_stock_entries", "company_annlee_vouchers",
          "company_annlee_customers", "company_annlee_suppliers", "company_annlee_spoilage",
          "company_city_sales_products", "company_city_sales_stock_entries", "company_city_sales_vouchers",
          "company_city_sales_customers", "company_city_sales_suppliers", "company_city_sales_spoilage"
        ];
        keysToRemove.forEach(k => localStorage.removeItem(k));
        localStorage.setItem("app_fresh_slate_v1", "true");
      }"""

content = content.replace(
    """  const loadData = async () => {
    setLoading(true);
    try {""",
    fresh_slate_code
)

with open('src/app/App.tsx', 'w', encoding='utf-8') as f:
    f.write(content)

print("SUCCESS: Updated App.tsx to provide a 100% fresh, clean website state!")
