import json
import re

items_to_remove_ids = {
    "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9",
    "p_user_10", "p_user_38", "p_user_40", "p_user_41", "p_user_42", "p_user_43", "p_user_44",
    "p_d1", "p_f1", "p_v1", "p_p1", "p_pk1", "p_m1", "p_fr1"
}

items_to_remove_names = {
    "saffron", "cardamom", "turmeric", "black pepper", "almonds", "cashew nuts",
    "pistachios", "mangoes", "fresh onions", "olive oil-fgragrata-12x500ml",
    "beans", "coconut powder-royal-12x1kg", "full cream milk-promes-12x1ltr",
    "cashew", "local lettuce-bag", "pista", "anchor butter 250g", "jasmine rice 25kg",
    "local lettuce 5kg", "chicken whole 10x1200g", "corrugated cartons 50s",
    "garam masala 1kg", "frozen beef cutlet 5kg"
}

# 1. Update server/data.json
with open("server/data.json", "r", encoding="utf-8") as f:
    data = json.load(f)

old_count = len(data.get("products", []))
data["products"] = [
    p for p in data.get("products", [])
    if p.get("id") not in items_to_remove_ids and p.get("name", "").lower().strip() not in items_to_remove_names
]
new_count = len(data["products"])

# Clean entries referencing removed products
data["entries"] = [
    e for e in data.get("entries", [])
    if e.get("productId") not in items_to_remove_ids
]

with open("server/data.json", "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)

print(f"Updated server/data.json: product count went from {old_count} to {new_count}")

# 2. Update INITIAL_PRODUCTS in server/db.ts
with open("server/db.ts", "r", encoding="utf-8") as f:
    db_content = f.read()

# We can update the db.ts file by filtering the INITIAL_PRODUCTS array block in JS/TS
def filter_initial_products(match):
    prefix = match.group(1) # const INITIAL_PRODUCTS: Product[] = [
    array_body = match.group(2) # JSON-like array elements
    suffix = match.group(3) # ];
    
    # We will iterate through products in INITIAL_PRODUCTS
    # and re-construct array without removed items
    import ast
    try:
        # Convert JS object strings to valid Python structure
        py_str = array_body.replace('true', 'True').replace('false', 'False')
        products = ast.literal_eval(py_str)
        filtered_products = [
            p for p in products
            if p.get("id") not in items_to_remove_ids and p.get("name", "").lower().strip() not in items_to_remove_names
        ]
        new_array_json = json.dumps(filtered_products, indent=2)
        return f"{prefix}{new_array_json}{suffix}"
    except Exception as err:
        print("Error parsing INITIAL_PRODUCTS in db.ts:", err)
        return match.group(0)

pattern = r'(const INITIAL_PRODUCTS: Product\[\] = )(\[.*?\])(;\n)'
new_db_content = re.sub(pattern, filter_initial_products, db_content, flags=re.DOTALL)

with open("server/db.ts", "w", encoding="utf-8") as f:
    f.write(new_db_content)

print("Updated server/db.ts INITIAL_PRODUCTS block successfully!")
