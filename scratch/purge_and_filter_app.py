import re

with open("src/app/App.tsx", "r", encoding="utf-8") as f:
    content = f.read()

# Define the helper block to insert
helper_code = '''
// Global blacklist of removed products requested by user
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
  if (p.id && REMOVED_PRODUCT_IDS.has(String(p.id))) return true;
  if (p.name && REMOVED_PRODUCT_NAMES.has(String(p.name).toLowerCase().trim())) return true;
  return false;
};

// Auto-purge removed items from browser localStorage on load
if (typeof window !== "undefined") {
  try {
    const keysToClean = [
      "custom_products_v2", "trading_app_products", "master_catalog_products",
      "company_fb_evening_products", "company_fb_fihara_products",
      "company_annlee_products", "company_city_sales_products", "company_all_products"
    ];
    keysToClean.forEach(key => {
      const raw = localStorage.getItem(key);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter((p: any) => !isRemovedProduct(p));
            localStorage.setItem(key, JSON.stringify(cleaned));
          }
        } catch(e){}
      }
    });
  } catch(e){}
}
'''

# Check if helper code is already inserted
if "isRemovedProduct" not in content:
    # Insert helper_code after imports in App.tsx
    # Find the end of imports (e.g. after the last import line or near top)
    pos = content.find("export function App()")
    if pos != -1:
        content = content[:pos] + helper_code + "\n\n" + content[pos:]
    else:
        content = helper_code + "\n\n" + content

# Also patch loadData inside App.tsx to use isRemovedProduct filter
# 1) In serverProds check:
content = content.replace(
    'if (pRes && pRes.ok) serverProds = await pRes.json();',
    'if (pRes && pRes.ok) { const raw = await pRes.json(); serverProds = Array.isArray(raw) ? raw.filter((p: any) => !isRemovedProduct(p)) : []; }'
)

# 2) In all-companies prodMap loop:
content = content.replace(
    'pList.forEach(p => {\n            if (!p || !p.name) return;',
    'pList.forEach(p => {\n            if (!p || !p.name || isRemovedProduct(p)) return;'
)

# 3) In single-company localProds loop / merge:
content = content.replace(
    '[...serverProds, ...localProds]\n        .filter(p => p && p.name)\n        .forEach(p => { if (p && p.id && !prodMap.has(p.id)) prodMap.set(p.id, p); });',
    '[...serverProds, ...localProds]\n        .filter(p => p && p.name && !isRemovedProduct(p))\n        .forEach(p => { if (p && p.id && !prodMap.has(p.id)) prodMap.set(p.id, p); });'
)

with open("src/app/App.tsx", "w", encoding="utf-8") as f:
    f.write(content)

print("Successfully patched src/app/App.tsx with global removed-product filtering and localStorage auto-purge!")
