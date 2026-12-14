import json
import re

# Read INITIAL_PRODUCTS from db.ts
with open("server/db.ts", "r", encoding="utf-8") as f:
    content = f.read()

# Extract INITIAL_PRODUCTS array block
match = re.search(r'const INITIAL_PRODUCTS: Product\[\] = (\[.*?\]);', content, re.DOTALL)
if not match:
    print("Could not find INITIAL_PRODUCTS in server/db.ts")
    exit(1)

initial_products_json_str = match.group(1)

# Fix trailing commas or TS unquoted keys if any
# Parse using eval or json clean
import ast
initial_products = ast.literal_eval(initial_products_json_str.replace('true', 'True').replace('false', 'False'))

# Load server/data.json
with open("server/data.json", "r", encoding="utf-8") as f:
    data = json.load(f)

# Replace products with INITIAL_PRODUCTS
data["products"] = initial_products

# Filter out entries that reference deleted product IDs (p_p1, p_d1, etc.)
deleted_ids = {"p_d1", "p_f1", "p_v1", "p_p1", "p_pk1", "p_m1", "p_fr1"}
data["entries"] = [e for e in data.get("entries", []) if e.get("productId") not in deleted_ids]

# Write back to server/data.json
with open("server/data.json", "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)

print("Successfully updated server/data.json! Removed all 7 marked items.")
