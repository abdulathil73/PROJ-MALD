with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

print("=== SEARCHING FOR UNPROTECTED PROPERTY ACCESSES IN LINES 2550-3583 ===")
for i in range(2549, 3583):
    line = lines[i]
    import re
    # Find obj.prop
    matches = re.findall(r'([a-zA-Z0-9_$]+)\.([a-zA-Z0-9_$]+)', line)
    for obj, prop in matches:
        if prop in ['id', 'productId', 'items', 'godown', 'quantity', 'pricePerUnit', 'grandTotal', 'subTotal', 'stock', 'unit', 'name', 'category', 'date']:
            # Check if optional chaining is used
            if not re.search(r'\b' + re.escape(obj) + r'\?\.\s*' + re.escape(prop) + r'\b', line):
                print(f"Line {i+1:5d}: {obj}.{prop}  -->  {line.strip()[:90]}")
