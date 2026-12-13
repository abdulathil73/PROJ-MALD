import json

clean_db = {
    "products": [],
    "entries": [],
    "customers": [],
    "suppliers": [],
    "vouchers": [],
    "spoilages": []
}

with open('server/data.json', 'w', encoding='utf-8') as f:
    json.dump(clean_db, f, indent=2)

with open('server/data.json.bak', 'w', encoding='utf-8') as f:
    json.dump(clean_db, f, indent=2)

print("SUCCESS: Reset server/data.json and server/data.json.bak to fresh empty database!")
