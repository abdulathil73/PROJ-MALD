import json

with open('server/data.json.bak', 'r', encoding='utf-8') as f:
    bak_data = json.load(f)

products = bak_data.get('products', [])
customers = bak_data.get('customers', [])
suppliers = bak_data.get('suppliers', [])

with open('server/data.json', 'r', encoding='utf-8') as f:
    raw = f.read()

entry1 = {
    "id": "e_inv_260808_0003",
    "productId": "p1_swz",
    "godown": "A",
    "type": "out",
    "quantity": 5,
    "pricePerUnit": 150,
    "date": "2026-08-08",
    "partner": "KENSA MALDIVES PVT LTD",
    "note": "Multi-product Sale",
    "subType": "billing",
    "paymentType": "credit",
    "partnerAddress": "Rising Sun, Ground Floor Finifenmaa Goali, Maldives 20014",
    "partnerPhone": "+9607896188",
    "partnerGST": "1138601GST501",
    "gstPercent": 12,
    "subTotal": 750,
    "grandTotal": 840,
    "invoiceNo": "INV-260808-0003",
    "items": [
        {
            "productId": "p1_swz",
            "godown": "A",
            "quantity": 5,
            "pricePerUnit": 150,
            "gstPercent": 12,
            "subTotal": 750,
            "grandTotal": 840
        }
    ],
    "payments": [
        {
            "method": "credit",
            "amount": 840
        }
    ]
}

lines = raw.splitlines()

# Find where real "vouchers": [ is (after line 50)
vouchers_idx = -1
for i in range(50, len(lines)):
    if '"vouchers": [' in lines[i]:
        vouchers_idx = i
        break

print("vouchers_idx line:", vouchers_idx + 1)

entries_text_lines = lines[49:vouchers_idx-1]
entries_json_str = "[\n" + "\n".join(entries_text_lines)
entries_json_str = entries_json_str.rstrip().rstrip(',') + "\n]"

other_entries = json.loads(entries_json_str)

all_entries = [entry1] + other_entries
print(f"Total entries recovered: {len(all_entries)}")

rest_text = "{\n" + "\n".join(lines[vouchers_idx:])
rest_json = json.loads(rest_text)

vouchers = rest_json.get('vouchers', [])
spoilages = rest_json.get('spoilages', [])

print(f"Total vouchers recovered: {len(vouchers)}")
print(f"Total spoilages recovered: {len(spoilages)}")

cust_names = {c['name'].lower() for c in customers}
supp_names = {s['name'].lower() for s in suppliers}

for e in all_entries:
    partner = e.get('partner')
    p_type = e.get('type')
    if partner:
        if p_type == 'out' and partner.lower() not in cust_names:
            print(f"Adding missing customer from entry: {partner}")
            customers.append({
                "id": f"c_{len(customers)+1}_gen",
                "name": partner,
                "address": e.get('partnerAddress', 'N/A'),
                "phone": e.get('partnerPhone', 'N/A'),
                "gstNo": e.get('partnerGST', 'N/A')
            })
            cust_names.add(partner.lower())
        elif p_type == 'in' and partner.lower() not in supp_names:
            print(f"Adding missing supplier from entry: {partner}")
            suppliers.append({
                "id": f"s_{len(suppliers)+1}_gen",
                "name": partner,
                "address": e.get('partnerAddress', 'N/A'),
                "phone": e.get('partnerPhone', 'N/A'),
                "gstNo": e.get('partnerGST', 'N/A')
            })
            supp_names.add(partner.lower())

full_db = {
    "products": products,
    "customers": customers,
    "suppliers": suppliers,
    "entries": all_entries,
    "vouchers": vouchers,
    "spoilages": spoilages
}

with open('server/data.json', 'w', encoding='utf-8') as f:
    json.dump(full_db, f, indent=2)

print("SUCCESSFULLY REPAIRED server/data.json!")
