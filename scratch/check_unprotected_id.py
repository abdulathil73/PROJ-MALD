with open('src/app/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

lines = text.splitlines()

# Search for patterns like `foo.id` where foo might be undefined
print("=== POTENTIAL UNPROTECTED `.id` ACCESSES IN APP.TSX ===")
for i, line in enumerate(lines):
    # match something.id
    import re
    matches = re.findall(r'([a-zA-Z0-9_\$\[\]\.\?\(\)]+)\.id\b', line)
    for m in matches:
        if m not in ['p', 'c', 's', 'e', 'v', 'item', 'i', 'comp', 'doc', 'lot', 'b', 'r', 'g', 'q', 'd', 'emp', 'activeProduct', 'activeCompany'] and '?' not in m:
            print(f"Line {i+1:5d}: {m}.id  --> {line.strip()[:100]}")
