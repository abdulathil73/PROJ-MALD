import urllib.request
import json

BASE = "http://localhost:5000"

# 1. Add test product
req = urllib.request.Request(
    f"{BASE}/api/products",
    data=json.dumps({
        "name": "TEST_DELETE_PRODUCT_TEMP",
        "category": "Other",
        "unit": "kg",
        "buyPrice": 10,
        "sellPrice": 20
    }).encode("utf-8"),
    headers={"Content-Type": "application/json"}
)
res = json.loads(urllib.request.urlopen(req).read())
prod_id = res["id"]
print("Created product:", prod_id, res["name"])

# 2. Verify exists
all_prods = json.loads(urllib.request.urlopen(f"{BASE}/api/products").read())
assert any(p["id"] == prod_id for p in all_prods), "Product not found after create"
print("Verified product is in API list.")

# 3. Delete product
del_req = urllib.request.Request(f"{BASE}/api/products/{prod_id}", method="DELETE")
del_res = json.loads(urllib.request.urlopen(del_req).read())
print("Delete response:", del_res)

# 4. Verify gone from API
all_prods_after = json.loads(urllib.request.urlopen(f"{BASE}/api/products").read())
assert not any(p["id"] == prod_id for p in all_prods_after), "Product still exists after delete!"
print("Verified product is COMPLETELY GONE from API.")

# 5. Check server/data.json
with open("server/data.json", "r", encoding="utf-8") as f:
    db_json = json.load(f)
assert not any(p.get("id") == prod_id for p in db_json.get("products", [])), "Still in server/data.json products!"
assert prod_id in db_json.get("deletedProducts", []), "Not tracked in deletedProducts tombstones!"
print("Verified product is permanently purged from server/data.json and tracked in deletedProducts tombstones!")
print("TEST PASSED 100%!")
